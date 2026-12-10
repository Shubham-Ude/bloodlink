function deterministicZoneAngle(id) {
  const str = String(id || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % 360;
  }
  return hash;
}

/**
 * Privacy Enforcement (Section 3.8):
 * "Share contact details and exact donor location with a requester only after the donor explicitly accepts."
 */
export function formatMatchForHospital(matchDoc, donorUser, donorProfile, rank = null) {
  const accepted = matchDoc.responseStatus === 'accepted';
  const hadMission = accepted || matchDoc.responseStatus === 'withdrawn';

  return {
    _id: matchDoc._id,
    rank,
    requestId: matchDoc.requestId,
    donorId: matchDoc.donorId,
    donorBloodGroup: matchDoc.donorBloodGroup,
    isCompatible: matchDoc.isCompatible,
    compatibilityType: matchDoc.compatibilityType,
    eligible: matchDoc.eligible,
    eligibilityReasons: matchDoc.eligibilityReasons || [],
    score: matchDoc.score,
    scoreBreakdown: matchDoc.scoreBreakdown,
    distanceKm: matchDoc.distanceKm,
    etaMinutes: matchDoc.etaMinutes,
    etaSource: matchDoc.etaSource,
    locationFreshness: matchDoc.locationFreshness || 'recent',
    locationUpdatedAt: matchDoc.locationUpdatedAt || null,
    tier: matchDoc.tier,
    notified: matchDoc.notified,
    notifiedAt: matchDoc.notifiedAt,
    notificationChannels: matchDoc.notificationChannels || [],
    responseStatus: matchDoc.responseStatus,
    respondedAt: matchDoc.respondedAt,
    fulfillmentStage: hadMission ? matchDoc.fulfillmentStage || 'accepted' : 'none',
    arrivalPin: null, // Never expose donor's Arrival PIN to hospital API payloads
    enRouteUpdatedAt: hadMission ? matchDoc.enRouteUpdatedAt || null : null,
    arrivedAt: hadMission ? matchDoc.arrivedAt || null : null,
    completedAt: hadMission ? matchDoc.completedAt || null : null,
    deferralReason: hadMission ? matchDoc.deferralReason || '' : '',
    messagesCount: hadMission ? (matchDoc.messages || []).length : 0,
    zoneAngleDeg: deterministicZoneAngle(matchDoc.donorId),
    privacyRedacted: !accepted,
    donorDetails: accepted
      ? {
          name: donorUser?.name || 'Verified Donor',
          phone: donorUser?.phone || null,
          email: donorUser?.email || null,
          areaLabel: donorProfile?.areaLabel || null,
          location: donorProfile?.location || null,
        }
      : {
          name: `Candidate #${String(matchDoc.donorId).slice(-4).toUpperCase()}`,
          phone: null,
          email: null,
          areaLabel: 'Hidden until donor accepts',
          location: null,
        },
  };
}
