import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCompatibility } from '../src/services/compatibility.js';
import { evaluateDonorEligibility } from '../src/services/eligibilityEngine.js';
import { haversineDistanceKm } from '../src/services/geo.js';
import { classifyLocationFreshness } from '../src/services/locationPingService.js';
import { assignTierForDistance, computeCompositeScore } from '../src/services/matchingEngine.js';

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

test('Eligibility Engine passes a verified compliant donor and returns disclaimer', () => {
  const result = evaluateDonorEligibility({
    age: 26,
    weight: 68,
    hemoglobin: 14.2,
    gender: 'male',
    lastDonationDate: daysAgo(95),
    conditions: {},
    availability: true,
    locationPermission: true,
    verificationStatus: 'verified',
  });
  assert.equal(result.eligible, true);
  assert.equal(result.reasons.length, 0);
  assert.match(result.disclaimer, /Preliminary software screening only/);
});

test('Eligibility Engine blocks unverified (pending) or rejected donors', () => {
  const pending = evaluateDonorEligibility({
    age: 25,
    weight: 62,
    hemoglobin: 14.0,
    gender: 'male',
    conditions: {},
    availability: true,
    locationPermission: true,
    verificationStatus: 'pending',
  });
  assert.equal(pending.eligible, false);
  assert.equal(pending.checks.hospitalVerification, false);
  assert.ok(pending.reasons.some((r) => r.includes('Pending hospital verification')));

  const rejected = evaluateDonorEligibility({
    age: 25,
    weight: 62,
    hemoglobin: 14.0,
    gender: 'male',
    conditions: {},
    availability: true,
    locationPermission: true,
    verificationStatus: 'rejected',
    verificationNotes: 'Incomplete CBC report',
  });
  assert.equal(rejected.eligible, false);
  assert.ok(rejected.reasons.some((r) => r.includes('Incomplete CBC report')));

  const snoozed = evaluateDonorEligibility({
    age: 25,
    weight: 62,
    hemoglobin: 14.0,
    gender: 'male',
    conditions: {},
    availability: true,
    locationPermission: true,
    verificationStatus: 'verified',
    snoozedUntil: new Date(Date.now() + 3600 * 1000),
  });
  assert.equal(snoozed.eligible, false);
  assert.equal(snoozed.checks.snooze, false);
  assert.ok(snoozed.reasons.some((r) => r.includes('snoozed')));
});

test('Eligibility Engine enforces age, weight, hemoglobin, 90/120 day donation gap, and conditions', () => {
  const underage = evaluateDonorEligibility({
    age: 17,
    weight: 50,
    hemoglobin: 13.0,
    gender: 'male',
    availability: true,
    locationPermission: true,
    verificationStatus: 'verified',
  });
  assert.equal(underage.eligible, false);
  assert.ok(underage.reasons.some((r) => r.includes('Age 17')));

  const lowHb = evaluateDonorEligibility({
    age: 25,
    weight: 44,
    hemoglobin: 12.0,
    gender: 'female',
    lastDonationDate: daysAgo(100),
    conditions: { recentInfection: true },
    availability: true,
    locationPermission: true,
    verificationStatus: 'verified',
  });
  assert.equal(lowHb.eligible, false);
  assert.ok(lowHb.reasons.some((r) => r.includes('Weight')));
  assert.ok(lowHb.reasons.some((r) => r.includes('Hemoglobin')));
  assert.ok(lowHb.reasons.some((r) => r.includes('120 days')));
  assert.ok(lowHb.reasons.some((r) => r.includes('recent infection')));
});

test('Compatibility Matrix handles exact, compatible, and incompatible pairs', () => {
  assert.deepEqual(evaluateCompatibility('A+', 'A+'), {
    isCompatible: true,
    compatibilityType: 'exact',
  });
  assert.deepEqual(evaluateCompatibility('A+', 'O-'), {
    isCompatible: true,
    compatibilityType: 'compatible',
  });
  assert.deepEqual(evaluateCompatibility('O-', 'O+'), {
    isCompatible: false,
    compatibilityType: 'incompatible',
  });
  assert.deepEqual(evaluateCompatibility('AB+', 'B-'), {
    isCompatible: true,
    compatibilityType: 'compatible',
  });
});

test('Haversine, tier assignment, and composite scoring order closer exact donors higher', () => {
  const distKm = haversineDistanceKm([73.7582, 18.6458], [73.7652, 18.6495]);
  assert.ok(distKm > 0 && distKm < 2);
  assert.equal(assignTierForDistance(3.2, [5, 15, 35]), 1);
  assert.equal(assignTierForDistance(10.0, [5, 15, 35]), 2);
  assert.equal(assignTierForDistance(25.0, [5, 15, 35]), 3);
  assert.equal(assignTierForDistance(40.0, [5, 15, 35]), null);

  const nearExact = computeCompositeScore({
    compatibilityType: 'exact',
    distanceKm: 1.5,
    daysSinceLastDonation: 180,
    totalNotified: 4,
    totalAccepted: 4,
  });
  const farCompatible = computeCompositeScore({
    compatibilityType: 'compatible',
    distanceKm: 18.0,
    daysSinceLastDonation: 100,
    totalNotified: 4,
    totalAccepted: 1,
  });
  assert.ok(nearExact.score > farCompatible.score);

  const liveConf = classifyLocationFreshness(new Date());
  const staleConf = classifyLocationFreshness(daysAgo(3));
  assert.equal(liveConf.freshness, 'live');
  assert.equal(staleConf.freshness, 'stale');

  const liveScore = computeCompositeScore({
    compatibilityType: 'exact',
    distanceKm: 4.0,
    daysSinceLastDonation: 180,
    totalNotified: 2,
    totalAccepted: 2,
    locationConfidence: liveConf.confidence,
  });
  const staleScore = computeCompositeScore({
    compatibilityType: 'exact',
    distanceKm: 4.0,
    daysSinceLastDonation: 180,
    totalNotified: 2,
    totalAccepted: 2,
    locationConfidence: staleConf.confidence,
  });
  assert.ok(liveScore.score > staleScore.score);
});
