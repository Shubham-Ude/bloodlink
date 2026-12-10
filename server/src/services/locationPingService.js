import { config } from '../config/env.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { COMPATIBILITY_MAP } from './compatibility.js';
import { getSocketIo } from './notificationService.js';

// Map<requestId, { expected: Set<userId>, responded: number, resolve: Function, timer: any }>
const pendingPings = new Map();

/**
 * Classifies how fresh a donor's coordinates are:
 * - 'live': updated within the last 5 minutes (e.g., via live request ping or foreground GPS)
 * - 'recent': updated within the last 24 hours
 * - 'stale': older than 24 hours (or missing timestamp)
 */
export function classifyLocationFreshness(locationUpdatedAt, referenceDate = new Date()) {
  if (!locationUpdatedAt) return { freshness: 'stale', confidence: 0.7 };
  const ts = new Date(locationUpdatedAt).getTime();
  if (Number.isNaN(ts)) return { freshness: 'stale', confidence: 0.7 };

  const ageMs = Math.max(0, referenceDate.getTime() - ts);
  const ageMinutes = ageMs / (1000 * 60);

  if (ageMinutes <= 5) {
    return { freshness: 'live', confidence: 1.0 };
  }
  if (ageMinutes <= 24 * 60) {
    return { freshness: 'recent', confidence: 0.9 };
  }
  return { freshness: 'stale', confidence: 0.7 };
}

/**
 * Sends a real-time Socket.io `location:ping` to all currently connected,
 * compatible, verified, available donors with locationPermission enabled, and
 * waits up to `config.locationPingWindowMs` for fresh GPS coordinates before ranking.
 * Returns immediately (0ms) if no compatible donor sockets are connected.
 */
export async function pingConnectedCompatibleDonors({ requestId, bloodGroup }) {
  const io = getSocketIo();
  if (!io) return { pingedCount: 0, updatedCount: 0 };

  const allowedGroups = COMPATIBILITY_MAP[bloodGroup] || [bloodGroup];
  const candidates = await DonorProfile.find({
    bloodGroup: { $in: allowedGroups },
    verificationStatus: 'verified',
    availability: true,
    locationPermission: true,
  })
    .select('userId')
    .lean();

  const connectedUserIds = candidates
    .map((c) => String(c.userId))
    .filter((uid) => {
      const room = io.sockets.adapter.rooms.get(`user:${uid}`);
      return room && room.size > 0;
    });

  if (connectedUserIds.length === 0 || config.locationPingWindowMs <= 0) {
    return { pingedCount: connectedUserIds.length, updatedCount: 0 };
  }

  const reqKey = String(requestId);

  return new Promise((resolve) => {
    const entry = {
      expected: new Set(connectedUserIds),
      responded: 0,
      resolve: null,
      timer: null,
    };

    const finish = () => {
      if (entry.timer) clearTimeout(entry.timer);
      pendingPings.delete(reqKey);
      resolve({ pingedCount: connectedUserIds.length, updatedCount: entry.responded });
    };

    entry.resolve = finish;
    entry.timer = setTimeout(finish, config.locationPingWindowMs);
    if (typeof entry.timer.unref === 'function') {
      entry.timer.unref();
    }

    pendingPings.set(reqKey, entry);

    for (const uid of connectedUserIds) {
      io.to(`user:${uid}`).emit('location:ping', {
        requestId: reqKey,
        bloodGroup,
      });
    }
  });
}

/**
 * Handles a donor app's `location:pong` response, updating MongoDB DonorProfile
 * coordinates + freshness metadata and unblocking the request's ping waiter if ready.
 */
export async function handleLocationPong({
  userId,
  requestId,
  coordinates,
  accuracyMeters = null,
}) {
  if (Array.isArray(coordinates) && coordinates.length === 2) {
    const [lng, lat] = coordinates.map(Number);
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      // Skip coarse readings (> 1500m) only if accuracy is explicitly poor
      const acc = accuracyMeters !== null && accuracyMeters !== undefined ? Number(accuracyMeters) : null;
      if (acc === null || !Number.isFinite(acc) || acc <= 1500) {
        await DonorProfile.updateOne(
          { userId },
          {
            $set: {
              location: { type: 'Point', coordinates: [lng, lat] },
              locationUpdatedAt: new Date(),
              locationAccuracyMeters: acc,
              locationSource: 'live_ping',
            },
          }
        );
      }
    }
  }

  if (requestId) {
    const entry = pendingPings.get(String(requestId));
    if (entry && entry.expected.has(String(userId))) {
      entry.expected.delete(String(userId));
      entry.responded += 1;
      if (entry.expected.size === 0) {
        entry.resolve();
      }
    }
  }
}
