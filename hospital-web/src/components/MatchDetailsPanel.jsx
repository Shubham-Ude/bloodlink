import React, { useState } from 'react';
import {
  Activity,
  Ban,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Radar,
  Share2,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import RadarMap from './RadarMap';

const STATUS_BADGE = {
  matching: 'bg-amber-100 text-amber-800 border-amber-200',
  open: 'bg-amber-100 text-amber-800 border-amber-200',
  partially_fulfilled: 'bg-sky-100 text-sky-800 border-sky-200',
  fulfilled: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  exhausted: 'bg-rose-100 text-rose-800 border-rose-200',
};

const RESPONSE_BADGE = {
  accepted: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  declined: 'bg-rose-100 text-rose-700 border-rose-200',
  withdrawn: 'bg-orange-100 text-orange-800 border-orange-200',
  notified: 'bg-blue-100 text-blue-800 border-blue-200',
  pending: 'bg-slate-100 text-slate-600 border-slate-200',
  expired: 'bg-slate-100 text-slate-500 border-slate-200',
  ineligible: 'bg-amber-50 text-amber-700 border-amber-200',
};

const STAGE_LABEL = {
  accepted: 'Accepted',
  en_route: 'On the Way',
  arrived: 'Arrived at Hospital',
  donated: 'Donation Completed',
  deferred: 'Deferred at Exam',
  withdrawn: 'Withdrew Midway',
};

export default function MatchDetailsPanel({
  details,
  loading,
  onEscalate,
  onCancelRequest,
  onReloadRequest,
  onOpenChat,
  escalating,
}) {
  const [showIneligible, setShowIneligible] = useState(true);
  const [showAudit, setShowAudit] = useState(true);
  const [pinByMatch, setPinByMatch] = useState({});
  const [outcomeError, setOutcomeError] = useState('');
  const [actingMatchId, setActingMatchId] = useState(null);
  const [relaying, setRelaying] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [deferMatchId, setDeferMatchId] = useState(null);
  const [deferReason, setDeferReason] = useState('Unable to complete donation');

  if (loading && !details) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
        Loading matching pipeline diagnostics...
      </div>
    );
  }

  if (!details) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
        <Radar className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-800">Select an Emergency Request</h3>
        <p className="text-sm text-slate-500 mt-1">
          Choose a request from the left panel or dispatch a new emergency blood request to view eligibility filtering, the live radar map, ranked candidates, and donor responses.
        </p>
      </div>
    );
  }

  const {
    request,
    eligibleMatches,
    ineligibleMatches,
    tierRadiiKm = [5, 15, 35],
    disclaimer,
  } = details;
  const progressPct = Math.min(100, Math.round((request.acceptedUnits / request.units) * 100));
  const summary = request.screeningSummary || {};

  const donatedCount = (eligibleMatches || []).filter(
    (m) => m.fulfillmentStage === 'donated'
  ).length;

  const canEscalate =
    request.escalationStatus === 'active' &&
    request.status !== 'fulfilled' &&
    request.status !== 'cancelled';

  const canCancel = request.status !== 'cancelled' && donatedCount < request.units;

  const handleConfirmCancelRequest = async () => {
    setCancelling(true);
    setOutcomeError('');
    try {
      await onCancelRequest(
        request._id,
        cancelReason.trim() || 'Emergency request cancelled by hospital staff'
      );
      setShowCancelConfirm(false);
      setCancelReason('');
    } catch (err) {
      setOutcomeError(err.message);
    } finally {
      setCancelling(false);
    }
  };

  const handleOutcome = async (matchId, outcome, customReason) => {
    setOutcomeError('');
    setActingMatchId(matchId);
    try {
      let body = { outcome };
      if (outcome === 'donated') {
        body.pin = pinByMatch[matchId] || '';
      } else {
        body.reason = (customReason || deferReason || 'Deferred / cancelled by hospital').trim();
      }

      await apiRequest(`/api/requests/${request._id}/matches/${matchId}/outcome`, {
        method: 'POST',
        body,
      });
      setDeferMatchId(null);
      await onReloadRequest(request._id);
    } catch (err) {
      setOutcomeError(err.message);
    } finally {
      setActingMatchId(null);
    }
  };

  const handleRelay = async () => {
    setRelaying(true);
    setOutcomeError('');
    try {
      await apiRequest(`/api/requests/${request._id}/relay`, { method: 'POST' });
      await onReloadRequest(request._id);
    } catch (err) {
      setOutcomeError(err.message);
    } finally {
      setRelaying(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Request Header + Fulfillment Progress */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center justify-center px-3 py-1 rounded-lg bg-rose-600 text-white font-extrabold text-base">
                {request.bloodGroup}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border uppercase ${
                  STATUS_BADGE[request.status] || STATUS_BADGE.matching
                }`}
              >
                {request.status.replace('_', ' ')}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 uppercase">
                Urgency: {request.urgency}
              </span>
              {request.urgencyProfile && (
                <span className="px-2 py-0.5 rounded-full text-[11px] bg-indigo-50 text-indigo-700 font-medium">
                  Batch {request.urgencyProfile.batchSize} •{' '}
                  {Math.round(request.urgencyProfile.timeoutMs / 1000)}s/tier
                </span>
              )}
            </div>
            <p className="text-sm font-medium text-slate-700 mt-2">
              {request.hospitalName} • {request.hospitalAddress}
            </p>
            {request.notes && (
              <p className="text-xs text-slate-500 mt-1">Notes: {request.notes}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEscalate && (
              <button
                type="button"
                disabled={escalating}
                onClick={() => onEscalate(request._id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Radar className="w-3.5 h-3.5" />
                {escalating ? 'Escalating...' : 'Escalate Next Tier'}
              </button>
            )}
            {request.status !== 'fulfilled' && request.status !== 'cancelled' && (
              <button
                type="button"
                disabled={relaying}
                onClick={handleRelay}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                {relaying ? 'Relaying...' : 'Relay to Partner Hospitals'}
              </button>
            )}
            {canCancel && (
              <button
                type="button"
                onClick={() => setShowCancelConfirm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                Cancel Request
              </button>
            )}
          </div>
        </div>

        {showCancelConfirm && canCancel && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5">
            <p className="text-xs font-bold text-rose-900">
              Cancel this {request.bloodGroup} emergency request? Accepted pending donors will be released cleanly without cooldown penalty.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Reason (optional, e.g., Arranged from blood bank)"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-rose-300 rounded-lg"
              />
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancelRequest}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancel Request'}
              </button>
              <button
                type="button"
                onClick={() => setShowCancelConfirm(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Keep Active
              </button>
            </div>
          </div>
        )}

        {/* Fulfillment Bar + Staged Escalation Tracker */}
        <div className="grid md:grid-cols-2 gap-5 mt-5 pt-5 border-t border-slate-100">
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
              <span>Fulfillment Progress</span>
              <span>
                {request.acceptedUnits} / {request.units} unit(s) accepted ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
              <span>Staged Radius Escalation</span>
              <span className="text-slate-500">
                Status: {request.escalationStatus.replace('_', ' ')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {tierRadiiKm.map((radius, idx) => {
                const tierNum = idx + 1;
                const active = request.currentTier >= tierNum;
                const current = request.currentTier === tierNum;
                return (
                  <div
                    key={tierNum}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg border text-center text-xs font-semibold ${
                      current
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-800'
                        : active
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    Tier {tierNum}: {radius} km
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Relayed Partner Hospitals Banner */}
        {request.relayedHospitals?.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
              <Building2 className="w-3.5 h-3.5" />
              Relayed to Partner Hospitals:
            </span>
            {request.relayedHospitals.map((rh) => (
              <span
                key={rh.hospitalId}
                className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-medium"
              >
                {rh.hospitalName} ({rh.distanceKm} km)
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Live Privacy-Preserving Radar Map */}
      <RadarMap
        request={request}
        eligibleMatches={eligibleMatches}
        tierRadiiKm={tierRadiiKm}
      />

      {/* Preliminary Screening & Compatibility Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Donors Screened</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {summary.totalDonorsEvaluated ?? 0}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Blood Compatible</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {summary.compatibleCount ?? 0}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-emerald-700">
            Prelim. Eligible
          </p>
          <p className="text-2xl font-bold text-emerald-800 mt-1">
            {summary.eligibleCompatibleCount ?? eligibleMatches.length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-amber-700">
            Filtered Out
          </p>
          <p className="text-2xl font-bold text-amber-800 mt-1">
            {summary.ineligibleCompatibleCount ?? ineligibleMatches.length}
          </p>
        </div>
      </div>

      {outcomeError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {outcomeError}
        </div>
      )}

      {/* Ranked Eligible Matches Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Ranked Compatible & Preliminarily Eligible Donors ({eligibleMatches.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Scored by compatibility, proximity, recency & reliability
          </span>
        </div>

        {eligibleMatches.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No preliminarily eligible compatible donors found for this blood group.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Blood & Match</th>
                  <th className="px-4 py-3">Composite Score</th>
                  <th className="px-4 py-3">Distance / ETA</th>
                  <th className="px-4 py-3">Tier & Status</th>
                  <th className="px-4 py-3">Donor Contact, Handshake & Chat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {eligibleMatches.map((m) => (
                  <tr key={m._id} className="hover:bg-slate-50/70 align-top">
                    <td className="px-4 py-3 font-bold text-slate-900">#{m.rank}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                          {m.donorBloodGroup}
                        </span>
                        <span className="capitalize text-slate-600 font-medium">
                          {m.compatibilityType}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{m.score} / 100</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        C:{m.scoreBreakdown?.compatibilityScore} • P:{m.scoreBreakdown?.proximityScore} • R:{m.scoreBreakdown?.recencyScore} • H:{m.scoreBreakdown?.reliabilityScore}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{m.distanceKm} km</div>
                      <div className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                        <Clock className="w-3 h-3" />
                        ~{m.etaMinutes} min (
                        {m.etaSource === 'routing_api' ? 'Route API' : 'Haversine'})
                      </div>
                      <div className="mt-1">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                            m.locationFreshness === 'live'
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.locationFreshness === 'stale'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {m.locationFreshness === 'live'
                            ? 'Live GPS'
                            : m.locationFreshness === 'stale'
                            ? 'Stale GPS'
                            : 'Recent GPS'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1 items-start">
                        <span className="text-[11px] font-semibold text-slate-700">
                          {m.tier ? `Tier ${m.tier}` : 'Beyond Max Tier'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase ${
                            RESPONSE_BADGE[m.responseStatus] || RESPONSE_BADGE.pending
                          }`}
                        >
                          {m.responseStatus === 'pending' && m.tier
                            ? `Queued (Tier ${m.tier})`
                            : m.responseStatus}
                        </span>
                        {m.responseStatus === 'accepted' && m.fulfillmentStage && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                            {STAGE_LABEL[m.fulfillmentStage] || m.fulfillmentStage}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[260px]">
                      {m.privacyRedacted ? (
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 text-slate-500 bg-slate-100 px-2.5 py-1.5 rounded-lg">
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>
                              {m.donorDetails?.name} — Contact & GPS locked
                            </span>
                          </div>
                          {m.responseStatus === 'withdrawn' && (
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-2.5 py-1.5">
                              <span>
                                Withdrew midway{m.deferralReason ? `: ${m.deferralReason}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenChat && onOpenChat(request._id, m._id)}
                                className="underline font-semibold cursor-pointer"
                              >
                                Chat Archive ({m.messagesCount || 0})
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 space-y-1.5 text-emerald-950">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-bold">
                              <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                              {m.donorDetails?.name}
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenChat && onOpenChat(request._id, m._id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3" />
                              {['donated', 'deferred', 'withdrawn'].includes(m.fulfillmentStage)
                                ? `Chat Archive (${m.messagesCount || 0}) →`
                                : `Open Chat (${m.messagesCount || 0}) →`}
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <Phone className="w-3 h-3 text-emerald-700" />
                            {m.donorDetails?.phone}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <Mail className="w-3 h-3 text-emerald-700" />
                            {m.donorDetails?.email}
                          </div>
                          {m.donorDetails?.location?.coordinates && (
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <MapPin className="w-3 h-3 text-emerald-700" />
                              {m.donorDetails.areaLabel} (
                              {m.donorDetails.location.coordinates[1].toFixed(4)},{' '}
                              {m.donorDetails.location.coordinates[0].toFixed(4)})
                            </div>
                          )}

                          {/* Arrival Handshake Controls */}
                          {['accepted', 'en_route', 'arrived'].includes(m.fulfillmentStage) && (
                            <div className="pt-2 mt-1.5 border-t border-emerald-200/80 space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <KeyRound className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <input
                                  type="text"
                                  maxLength={4}
                                  placeholder="4-digit PIN"
                                  value={pinByMatch[m._id] ?? ''}
                                  onChange={(e) =>
                                    setPinByMatch((prev) => ({
                                      ...prev,
                                      [m._id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 px-2 py-1 border border-emerald-300 rounded bg-white text-xs font-mono"
                                />
                                <button
                                  type="button"
                                  disabled={actingMatchId === m._id}
                                  onClick={() => handleOutcome(m._id, 'donated')}
                                  className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Confirm Donated
                                </button>
                              </div>
                              {deferMatchId === m._id ? (
                                <div className="p-2 rounded-lg bg-amber-50 border border-amber-300 space-y-1.5">
                                  <input
                                    type="text"
                                    value={deferReason}
                                    onChange={(e) => setDeferReason(e.target.value)}
                                    placeholder="Reason (e.g., Donor unavailable / Low BP)"
                                    className="w-full px-2 py-1 text-[11px] bg-white border border-amber-300 rounded"
                                  />
                                  <div className="flex gap-1.5">
                                    <button
                                      type="button"
                                      disabled={actingMatchId === m._id}
                                      onClick={() => handleOutcome(m._id, 'deferred', deferReason)}
                                      className="flex-1 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                                    >
                                      Confirm Release & Re-Open
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeferMatchId(null)}
                                      className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                                    >
                                      Back
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={actingMatchId === m._id}
                                  onClick={() => {
                                    setDeferMatchId(m._id);
                                    setDeferReason('Deferred / cancelled during screening');
                                  }}
                                  className="w-full py-1 rounded bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel Match / Defer & Re-Open Slot
                                </button>
                              )}
                            </div>
                          )}

                          {m.fulfillmentStage === 'deferred' && m.deferralReason && (
                            <p className="text-[11px] text-amber-800 font-medium">
                              Deferred: {m.deferralReason}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Filtered-out Compatible Donors with Retained Eligibility Reasons */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => setShowIneligible((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span className="text-sm font-bold text-slate-900">
              Filtered-Out Compatible Donors — Retained Eligibility Reasons ({ineligibleMatches.length})
            </span>
          </div>
          {showIneligible ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {showIneligible && (
          <div className="border-t border-slate-100 divide-y divide-slate-100">
            {ineligibleMatches.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                All compatible donors passed preliminary eligibility rules.
              </div>
            ) : (
              ineligibleMatches.map((m) => (
                <div
                  key={m._id}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-700">
                      {m.donorBloodGroup}
                    </span>
                    <span className="font-semibold text-slate-800">
                      {m.donorDetails?.name}
                    </span>
                    <span className="text-slate-500">({m.distanceKm} km)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {m.eligibilityReasons.map((reason, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900"
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Immutable Clinical & Dispatch Audit Trail */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => setShowAudit((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            <span className="text-sm font-bold text-slate-900">
              Clinical & Dispatch Audit Trail ({request.auditLog?.length ?? 0})
            </span>
          </div>
          {showAudit ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {showAudit && (
          <div className="border-t border-slate-100 divide-y divide-slate-100">
            {!request.auditLog?.length ? (
              <div className="p-4 text-xs text-slate-500">No audit entries recorded.</div>
            ) : (
              [...request.auditLog].reverse().map((entry, idx) => (
                <div
                  key={entry._id || idx}
                  className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px] font-bold text-slate-700 mr-2">
                      {entry.action}
                    </span>
                    <span className="text-slate-800">{entry.details}</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {entry.actorName} •{' '}
                    {entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : ''}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Preliminary Screening Medical Disclaimer (Section 3.4 & 5.5) */}
      <div className="bg-sky-50 border border-sky-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-sky-900">
        <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <span>
          <strong>Clinical Screening Notice:</strong>{' '}
          {disclaimer ||
            'Preliminary software screening only, not medical clearance. Final donation clearance must be determined by qualified medical professionals.'}
        </span>
      </div>
    </div>
  );
}
