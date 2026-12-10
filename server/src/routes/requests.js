import crypto from 'node:crypto';
import { Router } from 'express';
import { config } from '../config/env.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { BloodRequest } from '../models/BloodRequest.js';
import { DonorMatch } from '../models/DonorMatch.js';
import { BLOOD_GROUPS, DonorProfile } from '../models/DonorProfile.js';
import { Hospital } from '../models/Hospital.js';
import { User } from '../models/User.js';
import { evaluateDonorEligibility, MEDICAL_DISCLAIMER } from '../services/eligibilityEngine.js';
import {
  clearEscalationTimer,
  getUrgencyProfile,
  triggerTierNotification,
} from '../services/escalationScheduler.js';
import { estimateFallbackEtaMinutes, haversineDistanceKm } from '../services/geo.js';
import { pingConnectedCompatibleDonors } from '../services/locationPingService.js';
import { runMatchingPipeline } from '../services/matchingEngine.js';
import { emitDonorUpdate, emitHospitalUpdate } from '../services/notificationService.js';
import { formatMatchForHospital } from '../services/privacy.js';

const router = Router();

/**
 * Hospital creates an emergency blood request and triggers the matching +
 * urgency-adaptive Tier 1 staged escalation pipeline.
 */
router.post('/', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id });
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const { bloodGroup, units = 1, urgency = 'high', notes = '', coordinates } = req.body;

    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      return res.status(400).json({ error: 'Valid bloodGroup is required' });
    }

    const numUnits = Number(units);
    if (!Number.isInteger(numUnits) || numUnits < 1 || numUnits > 20) {
      return res.status(400).json({ error: 'units must be an integer between 1 and 20' });
    }

    if (!['critical', 'high', 'medium'].includes(urgency)) {
      return res.status(400).json({ error: 'urgency must be critical, high, or medium' });
    }

    const requestCoords =
      Array.isArray(coordinates) && coordinates.length === 2
        ? coordinates.map(Number)
        : hospital.location.coordinates;

    const urgencyProfile = getUrgencyProfile(urgency);

    const bloodRequest = await BloodRequest.create({
      hospitalId: hospital._id,
      bloodGroup,
      units: numUnits,
      urgency,
      notes: String(notes || '').trim(),
      location: {
        type: 'Point',
        coordinates: requestCoords,
      },
      status: 'matching',
      currentTier: 1,
      currentRadiusKm: config.escalationTierRadiiKm[0],
      escalationStatus: 'active',
      urgencyProfile,
      auditLog: [
        {
          action: 'REQUEST_CREATED',
          actorRole: 'hospital',
          actorName: hospital.hospitalName,
          details: `Created ${urgency.toUpperCase()} request for ${numUnits} unit(s) of ${bloodGroup}.`,
        },
      ],
    });

    // Ping connected compatible donors for fresh real-time GPS before ranking
    const pingStats = await pingConnectedCompatibleDonors({
      requestId: bloodRequest._id,
      bloodGroup,
    });
    if (pingStats.pingedCount > 0) {
      bloodRequest.auditLog.push({
        action: 'LIVE_GPS_PING',
        actorRole: 'system',
        actorName: 'Location Ping Service',
        details: `Pinged ${pingStats.pingedCount} connected compatible donor(s); received ${pingStats.updatedCount} fresh GPS update(s) prior to ranking.`,
      });
    }

    await runMatchingPipeline(bloodRequest);
    bloodRequest.auditLog.push({
      action: 'MATCHING_COMPLETED',
      actorRole: 'system',
      actorName: 'Matching Engine',
      details: `Screened ${bloodRequest.screeningSummary.totalDonorsEvaluated} donors: ${bloodRequest.screeningSummary.eligibleCompatibleCount} eligible compatible, ${bloodRequest.screeningSummary.ineligibleCompatibleCount} filtered out.`,
    });
    await bloodRequest.save();

    const updatedRequest = await triggerTierNotification(bloodRequest._id, 1);

    return res.status(201).json({
      request: updatedRequest,
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (err) {
    console.error('[Requests] POST / error:', err);
    return res.status(500).json({ error: 'Failed to create emergency request' });
  }
});

/**
 * Hospital lists its emergency blood requests.
 */
router.get('/', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const requests = await BloodRequest.find({ hospitalId: hospital._id })
      .sort({ createdAt: -1 })
      .lean();

    const requestIds = requests.map((r) => r._id);
    const matches = await DonorMatch.find({ requestId: { $in: requestIds } }).lean();

    const statsByRequest = new Map();
    for (const m of matches) {
      const key = String(m.requestId);
      if (!statsByRequest.has(key)) {
        statsByRequest.set(key, {
          notified: 0,
          accepted: 0,
          declined: 0,
          eligible: 0,
          donated: 0,
        });
      }
      const stat = statsByRequest.get(key);
      if (m.eligible) stat.eligible += 1;
      if (m.notified) stat.notified += 1;
      if (m.responseStatus === 'accepted') stat.accepted += 1;
      if (m.responseStatus === 'declined') stat.declined += 1;
      if (m.fulfillmentStage === 'donated') stat.donated += 1;
    }

    const enriched = requests.map((r) => ({
      ...r,
      hospitalName: hospital.hospitalName,
      hospitalAddress: hospital.address,
      matchStats: statsByRequest.get(String(r._id)) || {
        notified: 0,
        accepted: 0,
        declined: 0,
        eligible: 0,
        donated: 0,
      },
    }));

    return res.json({
      requests: enriched,
      tierRadiiKm: config.escalationTierRadiiKm,
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (err) {
    console.error('[Requests] GET / error:', err);
    return res.status(500).json({ error: 'Failed to load requests' });
  }
});

/**
 * Hospital views ranked matches, radar coordinates (privacy-enforced),
 * audit log, and screening reasons for a specific request.
 */
router.get('/:id/matches', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const request = await BloodRequest.findById(req.params.id).lean();
    if (!request) {
      return res.status(404).json({ error: 'Blood request not found' });
    }

    if (String(request.hospitalId) !== String(hospital._id)) {
      return res.status(403).json({ error: 'You do not have access to this request' });
    }

    const matches = await DonorMatch.find({ requestId: request._id })
      .sort({ eligible: -1, score: -1, distanceKm: 1 })
      .lean();

    const userIds = matches.map((m) => m.userId);
    const donorIds = matches.map((m) => m.donorId);

    const [users, donorProfiles] = await Promise.all([
      User.find({ _id: { $in: userIds } }).select('name email phone').lean(),
      DonorProfile.find({ _id: { $in: donorIds } }).select('areaLabel location').lean(),
    ]);

    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const donorMap = new Map(donorProfiles.map((d) => [String(d._id), d]));

    let rankCounter = 0;
    const formattedEligible = [];
    const formattedIneligible = [];

    for (const m of matches) {
      const donorUser = userMap.get(String(m.userId));
      const donorProfile = donorMap.get(String(m.donorId));
      if (m.eligible) {
        rankCounter += 1;
        formattedEligible.push(formatMatchForHospital(m, donorUser, donorProfile, rankCounter));
      } else {
        formattedIneligible.push(formatMatchForHospital(m, donorUser, donorProfile, null));
      }
    }

    return res.json({
      request: {
        ...request,
        hospitalName: hospital.hospitalName,
        hospitalAddress: hospital.address,
      },
      eligibleMatches: formattedEligible,
      ineligibleMatches: formattedIneligible,
      tierRadiiKm: config.escalationTierRadiiKm,
      disclaimer: MEDICAL_DISCLAIMER,
    });
  } catch (err) {
    console.error('[Requests] GET /:id/matches error:', err);
    return res.status(500).json({ error: 'Failed to load matches' });
  }
});

/**
 * Hospital manual tier escalation trigger.
 */
router.post('/:id/escalate', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    const request = await BloodRequest.findById(req.params.id);
    if (!hospital || !request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    if (String(request.hospitalId) !== String(hospital._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    request.auditLog.push({
      action: 'MANUAL_ESCALATION_TRIGGERED',
      actorRole: 'hospital',
      actorName: hospital.hospitalName,
      details: `Staff manually escalated from Tier ${request.currentTier} to Tier ${
        request.currentTier + 1
      }.`,
    });
    await request.save();

    const updated = await triggerTierNotification(request._id, request.currentTier + 1);
    return res.json({ request: updated });
  } catch (err) {
    console.error('[Requests] POST /:id/escalate error:', err);
    return res.status(500).json({ error: 'Failed to escalate request tier' });
  }
});

/**
 * Hospital-to-Hospital Overflow Relay: alerts nearby verified partner hospitals
 * within 50 km using MongoDB 2dsphere index when donor tiers are exhausted/short.
 */
router.post('/:id/relay', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    const request = await BloodRequest.findById(req.params.id);
    if (!hospital || !request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    if (String(request.hospitalId) !== String(hospital._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const nearbyHospitals = await Hospital.aggregate([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: request.location.coordinates },
          distanceField: 'distanceMeters',
          maxDistance: 50000,
          spherical: true,
          query: {
            _id: { $ne: hospital._id },
            verificationStatus: 'verified',
          },
        },
      },
    ]);

    const relays = nearbyHospitals.map((h) => ({
      hospitalId: h._id,
      hospitalName: h.hospitalName,
      address: h.address,
      distanceKm: haversineDistanceKm(request.location.coordinates, h.location?.coordinates),
      relayedAt: new Date(),
    }));

    request.relayedHospitals = relays;
    request.auditLog.push({
      action: 'OVERFLOW_RELAY_SENT',
      actorRole: 'hospital',
      actorName: hospital.hospitalName,
      details: `Relayed emergency ${request.bloodGroup} shortage to ${relays.length} nearby verified partner hospital(s).`,
    });
    await request.save();

    for (const r of relays) {
      emitHospitalUpdate(r.hospitalId, 'hospital:overflow_relay', {
        requestId: String(request._id),
        bloodGroup: request.bloodGroup,
        units: request.units,
        urgency: request.urgency,
        originHospitalName: hospital.hospitalName,
        distanceKm: r.distanceKm,
      });
    }

    return res.json({
      relayedCount: relays.length,
      relayedHospitals: relays,
      request,
    });
  } catch (err) {
    console.error('[Requests] POST /:id/relay error:', err);
    return res.status(500).json({ error: 'Failed to relay request to partner hospitals' });
  }
});

/**
 * Hospital cancels an active or pending-collection request.
 * Safely releases any accepted-not-yet-donated donor matches, restores their
 * pre-acceptance lastDonationDate, locks active chats, and notifies donors.
 */
router.patch('/:id/cancel', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    const request = await BloodRequest.findById(req.params.id);
    if (!hospital || !request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    if (String(request.hospitalId) !== String(hospital._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (request.status === 'cancelled') {
      return res.status(400).json({ error: 'Request is already cancelled' });
    }

    const matches = await DonorMatch.find({ requestId: request._id });
    const donatedCount = matches.filter((m) => m.fulfillmentStage === 'donated').length;
    if (donatedCount >= request.units) {
      return res.status(400).json({
        error: 'Cannot cancel request after all required units have been donated',
      });
    }

    const cancelReason = String(
      req.body?.reason || 'Emergency request cancelled by hospital staff'
    ).trim();

    for (const match of matches) {
      if (match.responseStatus === 'accepted' && match.fulfillmentStage !== 'donated') {
        match.responseStatus = 'withdrawn';
        match.fulfillmentStage = 'withdrawn';
        match.arrivalPin = '';
        match.deferralReason = cancelReason;
        await match.save();

        const donorProfile = await DonorProfile.findById(match.donorId);
        if (donorProfile) {
          donorProfile.lastDonationDate = match.previousLastDonationDate || null;
          const histEntry = donorProfile.donationHistory.find(
            (h) => String(h.requestId) === String(request._id)
          );
          if (histEntry && histEntry.status === 'scheduled') {
            histEntry.status = 'withdrawn';
          }
          await donorProfile.save();
        }

        const closePayload = {
          requestId: String(request._id),
          matchId: String(match._id),
          fulfillmentStage: 'withdrawn',
          chatLocked: true,
          lockReason: 'Request cancelled by hospital. Transcript preserved.',
        };
        emitHospitalUpdate(request.hospitalId, 'match:chat_closed', closePayload);
        emitDonorUpdate(match.userId, 'match:chat_closed', closePayload);
      }
    }

    request.acceptedUnits = donatedCount;
    request.status = 'cancelled';
    request.escalationStatus = 'stopped_cancelled';
    request.nextEscalationAt = null;
    request.auditLog.push({
      action: 'REQUEST_CANCELLED',
      actorRole: 'hospital',
      actorName: hospital.hospitalName,
      details: cancelReason,
    });
    await request.save();
    clearEscalationTimer(request._id);

    emitHospitalUpdate(request.hospitalId, 'request:status_updated', {
      requestId: String(request._id),
      status: request.status,
      escalationStatus: request.escalationStatus,
    });
    for (const match of matches) {
      if (match.notified) {
        emitDonorUpdate(match.userId, 'request:status_updated', {
          requestId: String(request._id),
          status: request.status,
        });
      }
    }

    return res.json({ request });
  } catch (err) {
    console.error('[Requests] PATCH /:id/cancel error:', err);
    return res.status(500).json({ error: 'Failed to cancel request' });
  }
});

/**
 * Donor responds (accept or decline) to an emergency blood request (Section 4.3 & 5.1).
 * Privacy rule (3.8): Only upon acceptance are contact details & exact location
 * revealed to the hospital. Generates a 4-digit Arrival PIN for hospital handshake.
 */
router.post('/:id/respond', authenticate, requireRole('donor'), async (req, res) => {
  try {
    const { decision } = req.body;
    if (!['accepted', 'declined'].includes(decision)) {
      return res.status(400).json({ error: 'decision must be accepted or declined' });
    }

    const donorProfile = await DonorProfile.findOne({ userId: req.user._id });
    if (!donorProfile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const request = await BloodRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ error: 'Blood request not found' });
    }

    if (request.status === 'cancelled') {
      return res.status(400).json({ error: 'This request has been cancelled by the hospital' });
    }

    const match = await DonorMatch.findOne({
      requestId: request._id,
      donorId: donorProfile._id,
    });

    if (!match || !match.notified) {
      return res.status(404).json({ error: 'No active notification found for this donor on this request' });
    }

    if (match.responseStatus === 'accepted' || match.responseStatus === 'declined') {
      return res.status(400).json({ error: `You have already ${match.responseStatus} this request` });
    }

    if (match.responseStatus === 'expired') {
      return res.status(400).json({
        error: 'This alert expired because you recently accepted another donation request.',
      });
    }

    if (decision === 'accepted') {
      const currentEligibility = evaluateDonorEligibility(donorProfile);
      if (!currentEligibility.eligible) {
        return res.status(400).json({
          error: currentEligibility.reasons[0] || 'You are currently not eligible to donate',
          reasons: currentEligibility.reasons,
        });
      }

      // Two-stage fresh GPS verification on Accept
      const { coordinates, accuracyMeters } = req.body;
      if (Array.isArray(coordinates) && coordinates.length === 2) {
        const freshCoords = coordinates.map(Number);
        if (freshCoords.every(Number.isFinite)) {
          const newDistanceKm = haversineDistanceKm(
            request.location.coordinates,
            freshCoords
          );
          const maxRadiusKm =
            config.escalationTierRadiiKm[config.escalationTierRadiiKm.length - 1] || 35;

          donorProfile.location = { type: 'Point', coordinates: freshCoords };
          donorProfile.locationUpdatedAt = new Date();
          donorProfile.locationSource = 'gps_foreground';
          if (accuracyMeters !== undefined) {
            donorProfile.locationAccuracyMeters = Number(accuracyMeters);
          }

          if (newDistanceKm > maxRadiusKm) {
            await donorProfile.save();
            match.distanceKm = newDistanceKm;
            match.locationFreshness = 'live';
            match.locationUpdatedAt = new Date();
            match.responseStatus = 'expired';
            await match.save();

            request.auditLog.push({
              action: 'ACCEPTANCE_BLOCKED_DISTANCE',
              actorRole: 'system',
              actorName: 'Distance Guard',
              details: `Donor's live GPS at acceptance is ${newDistanceKm} km away (exceeds max ${maxRadiusKm} km radius). Slot kept open for closer donors.`,
            });
            await request.save();

            return res.status(400).json({
              error: `Your live GPS shows you are ${newDistanceKm} km away (outside the ${maxRadiusKm} km emergency response radius). This request remains open for closer donors.`,
              distanceKm: newDistanceKm,
              maxRadiusKm,
              outOfRange: true,
            });
          }

          match.distanceKm = newDistanceKm;
          match.etaMinutes = estimateFallbackEtaMinutes(newDistanceKm);
          match.etaSource = 'haversine_fallback';
          match.locationFreshness = 'live';
          match.locationUpdatedAt = new Date();
        }
      }

      // Atomic unit-slot claim in MongoDB prevents race conditions when
      // multiple donors tap Accept simultaneously.
      const claimedRequest = await BloodRequest.findOneAndUpdate(
        {
          _id: request._id,
          status: { $in: ['open', 'matching', 'partially_fulfilled'] },
          $expr: { $lt: ['$acceptedUnits', '$units'] },
        },
        { $inc: { acceptedUnits: 1 } },
        { new: true }
      );

      if (!claimedRequest) {
        await DonorMatch.updateOne(
          { _id: match._id, responseStatus: 'notified' },
          { $set: { responseStatus: 'expired' } }
        );
        return res.status(409).json({
          error: 'This blood request was just fulfilled by another donor.',
          alreadyFulfilled: true,
        });
      }

      // Atomic match claim prevents double-tap duplicate acceptance by the same donor
      const updatedMatch = await DonorMatch.findOneAndUpdate(
        { _id: match._id, responseStatus: 'notified' },
        {
          $set: {
            responseStatus: 'accepted',
            respondedAt: new Date(),
            previousLastDonationDate: donorProfile.lastDonationDate || null,
            arrivalPin: String(crypto.randomInt(1000, 10000)),
            fulfillmentStage: 'accepted',
            distanceKm: match.distanceKm,
            etaMinutes: match.etaMinutes,
            etaSource: match.etaSource,
            locationFreshness: match.locationFreshness,
            locationUpdatedAt: match.locationUpdatedAt,
          },
        },
        { new: true }
      );

      if (!updatedMatch) {
        await BloodRequest.updateOne(
          { _id: request._id, acceptedUnits: { $gt: 0 } },
          { $inc: { acceptedUnits: -1 } }
        );
        return res.status(400).json({ error: 'You have already responded to this request' });
      }

      const now = new Date();
      donorProfile.totalAccepted += 1;
      donorProfile.lastDonationDate = now;
      const hospital = await Hospital.findById(request.hospitalId).lean();
      donorProfile.donationHistory.unshift({
        requestId: request._id,
        hospitalName: hospital?.hospitalName || 'Hospital',
        bloodGroup: request.bloodGroup,
        units: 1,
        donatedAt: now,
        status: 'scheduled',
      });
      await donorProfile.save();

      await DonorMatch.updateMany(
        {
          donorId: donorProfile._id,
          _id: { $ne: updatedMatch._id },
          responseStatus: { $in: ['pending', 'notified'] },
        },
        { $set: { responseStatus: 'expired' } }
      );

      const isNowFulfilled = claimedRequest.acceptedUnits >= claimedRequest.units;
      claimedRequest.status = isNowFulfilled ? 'fulfilled' : 'partially_fulfilled';
      if (isNowFulfilled) {
        claimedRequest.escalationStatus = 'stopped_fulfilled';
        claimedRequest.nextEscalationAt = null;
        clearEscalationTimer(request._id);
      }
      claimedRequest.auditLog.push({
        action: 'DONOR_ACCEPTED',
        actorRole: 'donor',
        actorName: req.user.name,
        details: `Donor accepted (${claimedRequest.acceptedUnits}/${claimedRequest.units} units). Arrival PIN issued.`,
      });
      await claimedRequest.save();

      if (isNowFulfilled) {
        const otherNotified = await DonorMatch.find({
          requestId: request._id,
          _id: { $ne: updatedMatch._id },
          responseStatus: { $in: ['pending', 'notified'] },
        })
          .select('userId')
          .lean();

        if (otherNotified.length > 0) {
          await DonorMatch.updateMany(
            {
              requestId: request._id,
              _id: { $ne: updatedMatch._id },
              responseStatus: { $in: ['pending', 'notified'] },
            },
            { $set: { responseStatus: 'expired' } }
          );
          for (const other of otherNotified) {
            emitDonorUpdate(other.userId, 'request:status_updated', {
              requestId: String(request._id),
              status: 'fulfilled',
            });
          }
        }
      }

      const hospitalPayloadMatch = formatMatchForHospital(
        updatedMatch.toObject(),
        req.user,
        donorProfile.toObject(),
        null
      );

      emitHospitalUpdate(request.hospitalId, 'match:response_updated', {
        requestId: String(request._id),
        requestStatus: claimedRequest.status,
        acceptedUnits: claimedRequest.acceptedUnits,
        units: claimedRequest.units,
        escalationStatus: claimedRequest.escalationStatus,
        match: hospitalPayloadMatch,
      });

      return res.json({
        message:
          'Accepted! Tap the hidden Arrival PIN on your Active Mission card to reveal it at the blood bank desk.',
        match: updatedMatch,
        requestStatus: claimedRequest.status,
        acceptedUnits: claimedRequest.acceptedUnits,
        units: claimedRequest.units,
      });
    }

    match.responseStatus = 'declined';
    match.respondedAt = new Date();
    await match.save();

    donorProfile.totalDeclined += 1;
    await donorProfile.save();
    request.auditLog.push({
      action: 'DONOR_DECLINED',
      actorRole: 'donor',
      actorName: `Candidate #${String(donorProfile._id).slice(-4).toUpperCase()}`,
      details: 'Candidate declined emergency request.',
    });
    await request.save();

    const hospitalPayloadMatch = formatMatchForHospital(
      match.toObject(),
      req.user,
      donorProfile.toObject(),
      null
    );

    emitHospitalUpdate(request.hospitalId, 'match:response_updated', {
      requestId: String(request._id),
      requestStatus: request.status,
      acceptedUnits: request.acceptedUnits,
      units: request.units,
      escalationStatus: request.escalationStatus,
      match: hospitalPayloadMatch,
    });

    return res.json({
      message: 'Response recorded. You will not be shared with the hospital.',
      match,
      requestStatus: request.status,
      acceptedUnits: request.acceptedUnits,
      units: request.units,
    });
  } catch (err) {
    console.error('[Requests] POST /:id/respond error:', err);
    return res.status(500).json({ error: 'Failed to record donor response' });
  }
});

/**
 * Donor updates live journey stage ('en_route' or 'arrived') after accepting.
 */
router.patch('/:id/journey', authenticate, requireRole('donor'), async (req, res) => {
  try {
    const { stage, coordinates } = req.body;
    if (!['en_route', 'arrived'].includes(stage)) {
      return res.status(400).json({ error: 'stage must be en_route or arrived' });
    }

    const donorProfile = await DonorProfile.findOne({ userId: req.user._id });
    const request = await BloodRequest.findById(req.params.id);
    if (!donorProfile || !request) {
      return res.status(404).json({ error: 'Request or donor profile not found' });
    }

    const match = await DonorMatch.findOne({
      requestId: request._id,
      donorId: donorProfile._id,
      responseStatus: 'accepted',
    });
    if (!match) {
      return res.status(404).json({ error: 'Accepted match not found for this request' });
    }

    if (Array.isArray(coordinates) && coordinates.length === 2) {
      donorProfile.location = { type: 'Point', coordinates: coordinates.map(Number) };
      await donorProfile.save();
      match.distanceKm = haversineDistanceKm(request.location.coordinates, coordinates.map(Number));
    }

    match.fulfillmentStage = stage;
    if (stage === 'en_route') match.enRouteUpdatedAt = new Date();
    if (stage === 'arrived') match.arrivedAt = new Date();
    await match.save();

    request.auditLog.push({
      action: stage === 'en_route' ? 'DONOR_EN_ROUTE' : 'DONOR_ARRIVED',
      actorRole: 'donor',
      actorName: req.user.name,
      details:
        stage === 'en_route'
          ? `Donor is on the way (${match.distanceKm} km away).`
          : 'Donor checked in at the hospital.',
    });
    await request.save();

    const formatted = formatMatchForHospital(
      match.toObject(),
      req.user,
      donorProfile.toObject(),
      null
    );

    emitHospitalUpdate(request.hospitalId, 'match:journey_updated', {
      requestId: String(request._id),
      match: formatted,
    });

    return res.json({ match });
  } catch (err) {
    console.error('[Requests] PATCH /:id/journey error:', err);
    return res.status(500).json({ error: 'Failed to update journey status' });
  }
});

/**
 * Hospital verifies Arrival PIN to complete donation OR defers donor at physical exam
 * (which automatically re-opens the unit slot and resumes staged escalation).
 */
router.post('/:id/matches/:matchId/outcome', authenticate, requireRole('hospital'), async (req, res) => {
  try {
    const { outcome, pin = '', reason = '' } = req.body;
    if (!['donated', 'deferred'].includes(outcome)) {
      return res.status(400).json({ error: 'outcome must be donated or deferred' });
    }

    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    const request = await BloodRequest.findById(req.params.id);
    if (!hospital || !request) {
      return res.status(404).json({ error: 'Request not found' });
    }
    if (String(request.hospitalId) !== String(hospital._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const match = await DonorMatch.findOne({ _id: req.params.matchId, requestId: request._id });
    if (!match || match.responseStatus !== 'accepted') {
      return res.status(404).json({ error: 'Accepted match not found' });
    }

    const donorProfile = await DonorProfile.findById(match.donorId);
    const donorUser = await User.findById(match.userId).select('name email phone').lean();

    if (outcome === 'donated') {
      if (match.arrivalPin && String(pin).trim() !== String(match.arrivalPin)) {
        return res.status(400).json({ error: 'Invalid 4-digit Arrival PIN' });
      }
      match.fulfillmentStage = 'donated';
      match.completedAt = new Date();
      match.arrivalPin = ''; // Vanish PIN once confirmed at hospital
      await match.save();

      if (donorProfile) {
        const histEntry = donorProfile.donationHistory.find(
          (h) => String(h.requestId) === String(request._id)
        );
        if (histEntry) histEntry.status = 'completed';
        await donorProfile.save();
      }

      request.auditLog.push({
        action: 'DONATION_COMPLETED',
        actorRole: 'hospital',
        actorName: hospital.hospitalName,
        details: `Verified Arrival PIN for ${donorUser?.name || 'Donor'} and completed donation.`,
      });
      await request.save();
    } else {
      match.fulfillmentStage = 'deferred';
      match.deferralReason = String(reason || 'Deferred during hospital physical screening').trim();
      match.arrivalPin = '';
      await match.save();

      if (donorProfile) {
        donorProfile.lastDonationDate = match.previousLastDonationDate || null;
        const histEntry = donorProfile.donationHistory.find(
          (h) => String(h.requestId) === String(request._id)
        );
        if (histEntry) histEntry.status = 'deferred';
        await donorProfile.save();
      }

      request.acceptedUnits = Math.max(0, request.acceptedUnits - 1);
      request.status = request.acceptedUnits > 0 ? 'partially_fulfilled' : 'matching';
      request.escalationStatus = 'active';
      request.auditLog.push({
        action: 'DONOR_DEFERRED_REOPENED',
        actorRole: 'hospital',
        actorName: hospital.hospitalName,
        details: `Donor deferred at exam (${match.deferralReason}). Slot re-opened (${request.acceptedUnits}/${request.units}).`,
      });
      await request.save();

      // Re-trigger notification in current tier for next available ranked donor
      await triggerTierNotification(request._id, request.currentTier || 1);
    }

    const formatted = formatMatchForHospital(
      match.toObject(),
      donorUser,
      donorProfile?.toObject(),
      null
    );

    emitHospitalUpdate(request.hospitalId, 'match:journey_updated', {
      requestId: String(request._id),
      requestStatus: request.status,
      acceptedUnits: request.acceptedUnits,
      units: request.units,
      match: formatted,
    });
    if (donorUser) {
      emitDonorUpdate(donorUser._id, 'request:status_updated', {
        requestId: String(request._id),
        fulfillmentStage: match.fulfillmentStage,
      });
    }

    const { chatLocked, lockReason } = getChatLockState(request, match);
    if (chatLocked) {
      const closePayload = {
        requestId: String(request._id),
        matchId: String(match._id),
        fulfillmentStage: match.fulfillmentStage,
        chatLocked: true,
        lockReason,
      };
      emitHospitalUpdate(request.hospitalId, 'match:chat_closed', closePayload);
      if (donorUser) {
        emitDonorUpdate(donorUser._id, 'match:chat_closed', closePayload);
      }
    }

    return res.json({
      match: formatted,
      request,
      chatLocked,
    });
  } catch (err) {
    console.error('[Requests] POST /:id/matches/:matchId/outcome error:', err);
    return res.status(500).json({ error: 'Failed to record donation outcome' });
  }
});

/**
 * Donor withdraws / cancels acceptance midway (before PIN-confirmed donation).
 * Atomically releases the claimed unit slot, restores previousLastDonationDate,
 * clears Arrival PIN, locks chat while preserving transcript, logs audit entry,
 * and immediately re-triggers staged tier notification for the next ranked donor.
 */
router.post('/:id/withdraw', authenticate, requireRole('donor'), async (req, res) => {
  try {
    const reason = String(req.body?.reason || 'Donor unable to complete donation').trim();
    const donorProfile = await DonorProfile.findOne({ userId: req.user._id });
    const request = await BloodRequest.findById(req.params.id);
    if (!donorProfile || !request) {
      return res.status(404).json({ error: 'Request or donor profile not found' });
    }

    const match = await DonorMatch.findOne({
      requestId: request._id,
      donorId: donorProfile._id,
    });
    if (!match || match.responseStatus !== 'accepted') {
      return res.status(400).json({ error: 'No active acceptance found for this request' });
    }

    if (match.fulfillmentStage === 'donated') {
      return res.status(400).json({ error: 'Cannot withdraw after donation is already completed' });
    }

    match.responseStatus = 'withdrawn';
    match.fulfillmentStage = 'withdrawn';
    match.arrivalPin = '';
    match.deferralReason = reason;
    await match.save();

    // Restore pre-acceptance donation date so donor isn't falsely locked out 90/120 days
    donorProfile.lastDonationDate = match.previousLastDonationDate || null;
    donorProfile.totalDeclined += 1;
    const histEntry = donorProfile.donationHistory.find(
      (h) => String(h.requestId) === String(request._id)
    );
    if (histEntry) histEntry.status = 'withdrawn';
    await donorProfile.save();

    // Atomically release the unit slot on BloodRequest
    let updatedRequest = await BloodRequest.findOneAndUpdate(
      { _id: request._id, acceptedUnits: { $gt: 0 } },
      { $inc: { acceptedUnits: -1 } },
      { new: true }
    );
    if (!updatedRequest) {
      updatedRequest = request;
    }

    if (updatedRequest.status !== 'cancelled') {
      updatedRequest.status =
        updatedRequest.acceptedUnits > 0 ? 'partially_fulfilled' : 'matching';
      updatedRequest.escalationStatus = 'active';
    }
    updatedRequest.auditLog.push({
      action: 'DONOR_WITHDRAWN_REOPENED',
      actorRole: 'donor',
      actorName: req.user.name,
      details: `Donor withdrew midway (${reason}). Slot re-opened (${updatedRequest.acceptedUnits}/${updatedRequest.units}).`,
    });
    await updatedRequest.save();

    if (updatedRequest.status !== 'cancelled') {
      await triggerTierNotification(updatedRequest._id, updatedRequest.currentTier || 1);
    }

    const formatted = formatMatchForHospital(
      match.toObject(),
      req.user,
      donorProfile.toObject(),
      null
    );

    emitHospitalUpdate(updatedRequest.hospitalId, 'match:journey_updated', {
      requestId: String(updatedRequest._id),
      requestStatus: updatedRequest.status,
      acceptedUnits: updatedRequest.acceptedUnits,
      units: updatedRequest.units,
      match: formatted,
    });

    const { chatLocked, lockReason } = getChatLockState(updatedRequest, match);
    const closePayload = {
      requestId: String(updatedRequest._id),
      matchId: String(match._id),
      fulfillmentStage: 'withdrawn',
      chatLocked,
      lockReason,
    };
    emitHospitalUpdate(updatedRequest.hospitalId, 'match:chat_closed', closePayload);
    emitDonorUpdate(req.user._id, 'match:chat_closed', closePayload);

    return res.json({
      message:
        'Acceptance withdrawn. The hospital has been notified and the slot has been re-opened for the next donor.',
      match,
      requestStatus: updatedRequest.status,
      acceptedUnits: updatedRequest.acceptedUnits,
    });
  } catch (err) {
    console.error('[Requests] POST /:id/withdraw error:', err);
    return res.status(500).json({ error: 'Failed to withdraw from request' });
  }
});

/**
 * Privacy-Gated Micro-Chat (unlocks ONLY after donor explicitly accepts).
 */
async function resolveAuthorizedChatContext(req) {
  const request = await BloodRequest.findById(req.params.id);
  const match = await DonorMatch.findOne({ _id: req.params.matchId, requestId: req.params.id });
  if (!request || !match) {
    return { errorStatus: 404, error: 'Request or match not found' };
  }

  if (!['accepted', 'withdrawn'].includes(match.responseStatus)) {
    return { errorStatus: 403, error: 'Chat unlocks only after donor accepts the request' };
  }

  if (req.user.role === 'hospital') {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital || String(hospital._id) !== String(request.hospitalId)) {
      return { errorStatus: 403, error: 'Forbidden' };
    }
    return { request, match, senderName: hospital.hospitalName };
  }

  if (req.user.role === 'donor') {
    if (String(match.userId) !== String(req.user._id)) {
      return { errorStatus: 403, error: 'Forbidden' };
    }
    return { request, match, senderName: req.user.name };
  }

  return { errorStatus: 403, error: 'Forbidden' };
}

function getChatLockState(request, match) {
  if (match.fulfillmentStage === 'donated') {
    return {
      chatLocked: true,
      lockReason:
        'Donation completed via PIN verification. Chat is disabled and transcript is preserved for analysis.',
    };
  }
  if (match.fulfillmentStage === 'deferred') {
    return {
      chatLocked: true,
      lockReason:
        'Donor deferred at physical exam. Chat is disabled and transcript is preserved for analysis.',
    };
  }
  if (match.fulfillmentStage === 'withdrawn') {
    return {
      chatLocked: true,
      lockReason:
        'Donor withdrew midway. Chat is disabled and transcript is preserved for analysis.',
    };
  }
  if (request.status === 'cancelled') {
    return {
      chatLocked: true,
      lockReason:
        'Request cancelled. Chat is disabled and transcript is preserved for analysis.',
    };
  }
  return { chatLocked: false, lockReason: '' };
}

router.get('/:id/matches/:matchId/chat', authenticate, async (req, res) => {
  try {
    const ctx = await resolveAuthorizedChatContext(req);
    if (ctx.error) return res.status(ctx.errorStatus).json({ error: ctx.error });
    const { chatLocked, lockReason } = getChatLockState(ctx.request, ctx.match);
    return res.json({
      messages: ctx.match.messages || [],
      chatLocked,
      lockReason,
    });
  } catch (err) {
    console.error('[Requests] GET chat error:', err);
    return res.status(500).json({ error: 'Failed to load chat messages' });
  }
});

router.post('/:id/matches/:matchId/chat', authenticate, async (req, res) => {
  try {
    const ctx = await resolveAuthorizedChatContext(req);
    if (ctx.error) return res.status(ctx.errorStatus).json({ error: ctx.error });

    const { chatLocked, lockReason } = getChatLockState(ctx.request, ctx.match);
    if (chatLocked) {
      return res.status(403).json({ error: lockReason, chatLocked: true });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const msg = {
      senderRole: req.user.role,
      senderName: ctx.senderName,
      text,
      sentAt: new Date(),
    };

    ctx.match.messages.push(msg);
    await ctx.match.save();
    const savedMsg = ctx.match.messages[ctx.match.messages.length - 1];

    const eventPayload = {
      requestId: String(ctx.request._id),
      matchId: String(ctx.match._id),
      message: savedMsg,
    };
    emitHospitalUpdate(ctx.request.hospitalId, 'match:chat_message', eventPayload);
    emitDonorUpdate(ctx.match.userId, 'match:chat_message', eventPayload);

    return res.status(201).json({ message: savedMsg, messages: ctx.match.messages });
  } catch (err) {
    console.error('[Requests] POST chat error:', err);
    return res.status(500).json({ error: 'Failed to send message' });
  }
});

export default router;
