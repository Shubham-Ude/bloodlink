import { config } from '../config/env.js';
import { BloodRequest } from '../models/BloodRequest.js';
import { DonorMatch } from '../models/DonorMatch.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { Hospital } from '../models/Hospital.js';
import { User } from '../models/User.js';
import { emitHospitalUpdate, notifyMatchedDonor } from './notificationService.js';

const activeTimers = new Map();

export function getUrgencyProfile(urgency) {
  if (urgency === 'critical') {
    return {
      timeoutMs: Math.min(config.escalationTierTimeoutMs, 25000),
      batchSize: 5,
      fatigueCap24h: Infinity,
    };
  }
  if (urgency === 'medium') {
    return {
      timeoutMs: Math.max(config.escalationTierTimeoutMs, 90000),
      batchSize: 2,
      fatigueCap24h: 2,
    };
  }
  return {
    timeoutMs: config.escalationTierTimeoutMs,
    batchSize: 3,
    fatigueCap24h: 3,
  };
}

export function clearEscalationTimer(requestId) {
  const key = String(requestId);
  const existing = activeTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    activeTimers.delete(key);
  }
}

/**
 * Notifies un-notified eligible candidates in the given radius tier using
 * urgency-adaptive batch sizes and 24-hour donor fatigue caps, records audit
 * logs, and schedules the next tier escalation if needed.
 */
export async function triggerTierNotification(requestId, tierNumber) {
  const request = await BloodRequest.findById(requestId);
  if (!request) return null;

  const urgencyProfile = getUrgencyProfile(request.urgency);

  if (
    request.status === 'fulfilled' ||
    request.status === 'cancelled' ||
    request.acceptedUnits >= request.units
  ) {
    request.escalationStatus = request.status === 'cancelled' ? 'stopped_cancelled' : 'stopped_fulfilled';
    request.nextEscalationAt = null;
    await request.save();
    clearEscalationTimer(request._id);
    return request;
  }

  const tierRadii = config.escalationTierRadiiKm;
  if (tierNumber > tierRadii.length) {
    request.escalationStatus = 'stopped_exhausted';
    if (request.acceptedUnits === 0) {
      request.status = 'exhausted';
    }
    request.nextEscalationAt = null;
    request.auditLog.push({
      action: 'ESCALATION_EXHAUSTED',
      actorRole: 'system',
      actorName: 'Escalation Scheduler',
      details: `All ${tierRadii.length} radius tiers exhausted without full fulfillment.`,
    });
    await request.save();
    clearEscalationTimer(request._id);
    emitHospitalUpdate(request.hospitalId, 'request:status_updated', {
      requestId: String(request._id),
      status: request.status,
      escalationStatus: request.escalationStatus,
      currentTier: request.currentTier,
      currentRadiusKm: request.currentRadiusKm,
      acceptedUnits: request.acceptedUnits,
      units: request.units,
    });
    return request;
  }

  const radiusKm = tierRadii[tierNumber - 1];
  const hospital = await Hospital.findById(request.hospitalId).lean();

  // Notify eligible matches up to this tier that have not been notified yet
  const candidates = await DonorMatch.find({
    requestId: request._id,
    eligible: true,
    notified: false,
    tier: { $ne: null, $lte: tierNumber },
  }).sort({ score: -1 });

  const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  let notifiedCount = 0;
  let skippedFatigue = 0;

  for (const match of candidates) {
    if (notifiedCount >= urgencyProfile.batchSize) break;

    if (Number.isFinite(urgencyProfile.fatigueCap24h)) {
      const recentCount = await DonorMatch.countDocuments({
        donorId: match.donorId,
        notified: true,
        notifiedAt: { $gte: cutoff24h },
      });
      if (recentCount >= urgencyProfile.fatigueCap24h) {
        skippedFatigue += 1;
        continue;
      }
    }

    const donorUser = await User.findById(match.userId).lean();
    if (!donorUser) continue;

    const channels = await notifyMatchedDonor({
      donorUser,
      hospital: hospital || { hospitalName: 'BloodLink Hospital', address: '' },
      request,
      match,
    });

    match.notified = true;
    match.notifiedAt = new Date();
    match.notificationChannels = channels;
    match.responseStatus = 'notified';
    await match.save();

    await DonorProfile.updateOne(
      { _id: match.donorId },
      { $inc: { totalNotified: 1 } }
    );

    notifiedCount += 1;
  }

  request.currentTier = tierNumber;
  request.currentRadiusKm = radiusKm;
  request.tierHistory.push({
    tier: tierNumber,
    radiusKm,
    notifiedCount,
    triggeredAt: new Date(),
  });
  request.auditLog.push({
    action: `TIER_${tierNumber}_NOTIFIED`,
    actorRole: 'system',
    actorName: 'Escalation Scheduler',
    details: `Tier ${tierNumber} (${radiusKm} km): notified ${notifiedCount} donor(s)${
      skippedFatigue > 0 ? `, ${skippedFatigue} skipped by 24h fatigue guard` : ''
    }.`,
  });

  request.nextEscalationAt = new Date(Date.now() + urgencyProfile.timeoutMs);
  request.escalationStatus = 'active';
  await request.save();
  scheduleNextTier(request._id, tierNumber + 1, urgencyProfile.timeoutMs);

  emitHospitalUpdate(request.hospitalId, 'request:tier_escalated', {
    requestId: String(request._id),
    currentTier: request.currentTier,
    currentRadiusKm: request.currentRadiusKm,
    notifiedCount,
    escalationStatus: request.escalationStatus,
    nextEscalationAt: request.nextEscalationAt,
  });

  return request;
}

export function scheduleNextTier(
  requestId,
  nextTierNumber,
  timeoutMs = config.escalationTierTimeoutMs
) {
  clearEscalationTimer(requestId);
  const timer = setTimeout(() => {
    triggerTierNotification(requestId, nextTierNumber).catch((err) => {
      console.error('[EscalationScheduler] Tier escalation error:', err);
    });
  }, timeoutMs);

  // Do not block Node process exit during tests or clean shutdown
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  activeTimers.set(String(requestId), timer);
}
