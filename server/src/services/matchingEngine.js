import { config } from '../config/env.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { DonorMatch } from '../models/DonorMatch.js';
import { User } from '../models/User.js';
import { evaluateCompatibility } from './compatibility.js';
import { evaluateDonorEligibility } from './eligibilityEngine.js';
import { estimateFallbackEtaMinutes, haversineDistanceKm } from './geo.js';
import { classifyLocationFreshness } from './locationPingService.js';
import { fetchRouteEtaMinutes } from './routingService.js';

const WEIGHTS = {
  compatibility: 0.35,
  proximity: 0.35,
  recency: 0.15,
  reliability: 0.15,
};

export function computeCompositeScore({
  compatibilityType,
  distanceKm,
  daysSinceLastDonation,
  totalNotified,
  totalAccepted,
  locationConfidence = 1.0,
}) {
  const compatibilityScore = compatibilityType === 'exact' ? 1.0 : 0.75;
  const rawProximity = Math.exp(-Math.max(0, distanceKm) / 18);
  const proximityScore = rawProximity * locationConfidence;

  let recencyScore = 1.0;
  if (daysSinceLastDonation !== null && daysSinceLastDonation !== undefined) {
    // Longer gap since last donation yields higher recency readiness score
    recencyScore = Math.min(1.0, Math.max(0.25, daysSinceLastDonation / 180));
  }

  // Bayesian smoothed reliability (prior 0.5 for donors with zero notifications)
  const notified = Number(totalNotified || 0);
  const accepted = Number(totalAccepted || 0);
  const reliabilityScore = (accepted + 1) / (notified + 2);

  const composite =
    (compatibilityScore * WEIGHTS.compatibility +
      proximityScore * WEIGHTS.proximity +
      recencyScore * WEIGHTS.recency +
      reliabilityScore * WEIGHTS.reliability) *
    100;

  return {
    score: Number(composite.toFixed(2)),
    scoreBreakdown: {
      compatibilityScore: Number((compatibilityScore * 100).toFixed(1)),
      proximityScore: Number((proximityScore * 100).toFixed(1)),
      recencyScore: Number((recencyScore * 100).toFixed(1)),
      reliabilityScore: Number((reliabilityScore * 100).toFixed(1)),
    },
  };
}

export function assignTierForDistance(distanceKm, tierRadiiKm = config.escalationTierRadiiKm) {
  for (let i = 0; i < tierRadiiKm.length; i += 1) {
    if (distanceKm <= tierRadiiKm[i]) {
      return i + 1;
    }
  }
  // If outside configured max radius, assign null (beyond max tier)
  return null;
}

/**
 * Executes the 4-stage matching pipeline (Steps 2-4 of Section 4.2):
 * 1. Geospatial query via MongoDB 2dsphere $geoNear
 * 2. Blood group compatibility filter
 * 3. Preliminary Eligibility Rule Engine (retaining failure reasons)
 * 4. Composite scoring + optional routing API ETA refinement for top candidates
 */
export async function runMatchingPipeline(bloodRequest) {
  const tierRadii = config.escalationTierRadiiKm;

  // Query donors ordered by 2dsphere proximity
  const donorDocs = await DonorProfile.aggregate([
    {
      $geoNear: {
        near: {
          type: 'Point',
          coordinates: bloodRequest.location.coordinates,
        },
        distanceField: 'geoDistanceMeters',
        spherical: true,
      },
    },
  ]);

  const userIds = donorDocs.map((d) => d.userId);
  const users = await User.find({ _id: { $in: userIds } }).select('name email phone role').lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  let compatibleCount = 0;
  let eligibleCompatibleCount = 0;
  let ineligibleCompatibleCount = 0;

  const eligibleCandidates = [];
  const ineligibleCompatibleDocs = [];

  for (const donor of donorDocs) {
    const user = userMap.get(String(donor.userId));
    if (!user || user.role !== 'donor') continue;

    const { isCompatible, compatibilityType } = evaluateCompatibility(
      bloodRequest.bloodGroup,
      donor.bloodGroup
    );

    if (!isCompatible) {
      continue;
    }

    compatibleCount += 1;

    const distanceKm = haversineDistanceKm(
      bloodRequest.location.coordinates,
      donor.location?.coordinates
    );

    const eligibility = evaluateDonorEligibility(donor);

    if (!eligibility.eligible) {
      ineligibleCompatibleCount += 1;
      ineligibleCompatibleDocs.push({
        requestId: bloodRequest._id,
        donorId: donor._id,
        userId: donor.userId,
        donorBloodGroup: donor.bloodGroup,
        isCompatible: true,
        compatibilityType,
        eligible: false,
        eligibilityReasons: eligibility.reasons,
        score: 0,
        scoreBreakdown: {
          compatibilityScore: 0,
          proximityScore: 0,
          recencyScore: 0,
          reliabilityScore: 0,
        },
        distanceKm,
        etaMinutes: null,
        etaSource: 'haversine_fallback',
        tier: assignTierForDistance(distanceKm, tierRadii),
        notified: false,
        responseStatus: 'ineligible',
      });
      continue;
    }

    eligibleCompatibleCount += 1;

    const { freshness: locationFreshness, confidence: locationConfidence } =
      classifyLocationFreshness(donor.locationUpdatedAt);

    const { score, scoreBreakdown } = computeCompositeScore({
      compatibilityType,
      distanceKm,
      daysSinceLastDonation: eligibility.daysSinceLastDonation,
      totalNotified: donor.totalNotified,
      totalAccepted: donor.totalAccepted,
      locationConfidence,
    });

    eligibleCandidates.push({
      requestId: bloodRequest._id,
      donorId: donor._id,
      userId: donor.userId,
      donorCoords: donor.location?.coordinates,
      donorBloodGroup: donor.bloodGroup,
      isCompatible: true,
      compatibilityType,
      eligible: true,
      eligibilityReasons: [],
      score,
      scoreBreakdown,
      distanceKm,
      etaMinutes: estimateFallbackEtaMinutes(distanceKm),
      etaSource: 'haversine_fallback',
      locationFreshness,
      locationUpdatedAt: donor.locationUpdatedAt || null,
      tier: assignTierForDistance(distanceKm, tierRadii),
      notified: false,
      responseStatus: 'pending',
    });
  }

  // Sort eligible candidates by composite score descending, then distance ascending
  eligibleCandidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.distanceKm - b.distanceKm;
  });

  // Step 4: Optional ETA refinement for top-ranked candidates
  const topN = Math.min(config.routingTopN, eligibleCandidates.length);
  if (config.routingApiUrl && topN > 0) {
    const topSlice = eligibleCandidates.slice(0, topN);
    let anyRouted = false;

    await Promise.all(
      topSlice.map(async (candidate) => {
        if (!candidate.donorCoords) return;
        const routeEta = await fetchRouteEtaMinutes(
          candidate.donorCoords,
          bloodRequest.location.coordinates
        );
        if (routeEta !== null) {
          candidate.etaMinutes = routeEta;
          candidate.etaSource = 'routing_api';
          anyRouted = true;
        }
      })
    );

    if (anyRouted) {
      topSlice.sort((a, b) => a.etaMinutes - b.etaMinutes || b.score - a.score);
      eligibleCandidates.splice(0, topN, ...topSlice);
    }
  }

  const allMatchesToInsert = [
    ...eligibleCandidates.map(({ donorCoords, ...rest }) => rest),
    ...ineligibleCompatibleDocs,
  ];

  let insertedMatches = [];
  if (allMatchesToInsert.length > 0) {
    insertedMatches = await DonorMatch.insertMany(allMatchesToInsert);
  }

  bloodRequest.screeningSummary = {
    totalDonorsEvaluated: donorDocs.length,
    compatibleCount,
    eligibleCompatibleCount,
    ineligibleCompatibleCount,
  };
  await bloodRequest.save();

  return insertedMatches;
}
