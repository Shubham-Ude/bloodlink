import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileText,
  History,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldAlert,
  User,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

const VERIFICATION_BADGE = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  verified: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-100 text-rose-800 border-rose-200',
};

export default function DonorVerificationPanel({
  donors,
  counts,
  statusFilter,
  onFilterChange,
  onRefresh,
  loading,
}) {
  const [notesByDonor, setNotesByDonor] = useState({});
  const [actingId, setActingId] = useState(null);
  const [error, setError] = useState('');
  const [selectedDonor, setSelectedDonor] = useState(null);

  const handleVerify = async (donorId, status) => {
    setError('');
    setActingId(donorId);
    try {
      const notes = notesByDonor[donorId] || '';
      await apiRequest(`/api/hospitals/donors/${donorId}/verify`, {
        method: 'PATCH',
        body: { status, notes },
      });
      await onRefresh();
      if (selectedDonor && selectedDonor._id === donorId) {
        const refreshed = await apiRequest(`/api/hospitals/donors/${donorId}`);
        setSelectedDonor(refreshed.donor);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setActingId(null);
    }
  };

  const tabs = [
    { key: 'pending', label: `Pending Review (${counts.pending ?? 0})` },
    { key: 'verified', label: `Verified (${counts.verified ?? 0})` },
    { key: 'rejected', label: `Rejected (${counts.rejected ?? 0})` },
    { key: 'all', label: 'All Donors' },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-rose-600" />
              <h2 className="text-lg font-bold text-slate-900">
                Donor Profiles & Medical Report Verification
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Inspect donor profiles, eligibility thresholds, donation history, and verify submitted medical reports before donors become eligible.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-slate-100">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onFilterChange(tab.key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {donors.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          No donors found in the &ldquo;{statusFilter}&rdquo; view.
        </div>
      ) : (
        <div className="space-y-4">
          {donors.map((d) => {
            const metricsPass = d.metricsEvaluation?.eligible;
            const report = d.medicalReport || {};
            const hasAttachment = Boolean(report.attachmentDataUrl);

            return (
              <div
                key={d._id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-md bg-rose-600 text-white font-bold text-sm">
                        {d.bloodGroup}
                      </span>
                      <h3 className="text-base font-bold text-slate-900">{d.name}</h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase border ${
                          VERIFICATION_BADGE[d.verificationStatus] || VERIFICATION_BADGE.pending
                        }`}
                      >
                        {d.verificationStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {d.email} • {d.phone} • {d.areaLabel}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {metricsPass ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg text-xs">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Metrics Pass
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-800 font-semibold bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg text-xs">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Metric Alert
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedDonor(d)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Profile
                    </button>
                  </div>
                </div>

                {/* Health Parameters Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50 rounded-xl p-3 border border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-500 block">Age / Gender</span>
                    <span className="font-bold text-slate-900">
                      {d.age} yrs • {d.gender}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Weight</span>
                    <span className="font-bold text-slate-900">{d.weight} kg</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Hemoglobin</span>
                    <span className="font-bold text-slate-900">{d.hemoglobin} g/dL</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Last Donation</span>
                    <span className="font-bold text-slate-900">
                      {d.lastDonationDate ? String(d.lastDonationDate).slice(0, 10) : 'Never'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Availability</span>
                    <span className="font-bold text-slate-900">
                      {d.availability ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                </div>

                {!metricsPass && d.metricsEvaluation?.reasons?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {d.metricsEvaluation.reasons.map((r, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                )}

                {/* Submitted Medical Report Box */}
                <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    Submitted Medical / Lab Report Details
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2 text-slate-700">
                    <div>
                      <span className="text-slate-500">Diagnostic Lab: </span>
                      <strong>{report.labName || 'Not specified'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Report Ref ID: </span>
                      <strong>{report.referenceId || 'Not specified'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Submitted: </span>
                      <strong>
                        {report.submittedAt ? String(report.submittedAt).slice(0, 10) : 'N/A'}
                      </strong>
                    </div>
                  </div>
                  {report.notes && (
                    <p className="text-slate-600">Donor Note: {report.notes}</p>
                  )}
                  {hasAttachment && (
                    <div className="pt-1">
                      <p className="text-[11px] font-semibold text-slate-600 mb-1">
                        Attached Report ({report.attachmentName || 'report'}):
                      </p>
                      {report.attachmentDataUrl.startsWith('data:image/') ? (
                        <img
                          src={report.attachmentDataUrl}
                          alt="Donor medical report"
                          className="max-h-48 rounded-lg border border-slate-200"
                        />
                      ) : (
                        <a
                          href={report.attachmentDataUrl}
                          download={report.attachmentName || 'donor-report'}
                          className="inline-flex items-center gap-1 text-indigo-600 font-semibold underline"
                        >
                          Download Attached Report ({report.attachmentName || 'file'})
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {d.verifiedAt && (
                  <div className="text-[11px] text-slate-500">
                    Reviewed by <strong>{d.verifiedByHospitalName}</strong> on{' '}
                    {String(d.verifiedAt).slice(0, 10)}
                    {d.verificationNotes ? ` — "${d.verificationNotes}"` : ''}
                  </div>
                )}

                {/* Verification Actions */}
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    placeholder="Hospital verification remarks (e.g., CBC & blood group confirmed)"
                    value={notesByDonor[d._id] ?? ''}
                    onChange={(e) =>
                      setNotesByDonor((prev) => ({ ...prev, [d._id]: e.target.value }))
                    }
                    className="flex-1 min-w-[220px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    disabled={actingId === d._id}
                    onClick={() => handleVerify(d._id, 'verified')}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    {d.verificationStatus === 'verified' ? 'Re-Verify' : 'Verify & Make Eligible'}
                  </button>
                  <button
                    type="button"
                    disabled={actingId === d._id}
                    onClick={() => handleVerify(d._id, 'rejected')}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-semibold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject Report
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Donor Profile Detail Modal */}
      {selectedDonor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-sm">
                  {selectedDonor.bloodGroup}
                </span>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{selectedDonor.name}</h3>
                  <p className="text-xs text-slate-500">
                    Donor Profile • Status: {selectedDonor.verificationStatus.toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDonor(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              {/* Contact & Area */}
              <div className="grid sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-4 border border-slate-100">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <div>
                    <span className="text-slate-500 block">Email</span>
                    <span className="font-semibold text-slate-900">{selectedDonor.email}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-slate-400" />
                  <div>
                    <span className="text-slate-500 block">Phone</span>
                    <span className="font-semibold text-slate-900">{selectedDonor.phone}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-slate-400" />
                  <div>
                    <span className="text-slate-500 block">Area</span>
                    <span className="font-semibold text-slate-900">{selectedDonor.areaLabel}</span>
                  </div>
                </div>
              </div>

              {/* Response & Reliability Stats */}
              <div className="grid grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <span className="text-slate-500 block">Alerts</span>
                  <span className="text-lg font-bold text-slate-900">
                    {selectedDonor.totalNotified ?? 0}
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <span className="text-slate-500 block">Accepted</span>
                  <span className="text-lg font-bold text-emerald-700">
                    {selectedDonor.totalAccepted ?? 0}
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <span className="text-slate-500 block">Declined</span>
                  <span className="text-lg font-bold text-rose-700">
                    {selectedDonor.totalDeclined ?? 0}
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
                  <span className="text-slate-500 block">Donations</span>
                  <span className="text-lg font-bold text-slate-900">
                    {selectedDonor.donationHistory?.length ?? 0}
                  </span>
                </div>
              </div>

              {/* Eligibility Breakdown */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-rose-600" />
                    Eligibility Rule Breakdown
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      selectedDonor.fullEligibility?.eligible
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {selectedDonor.fullEligibility?.eligible ? 'Eligible' : 'Not Currently Eligible'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  <div>Age: <strong>{selectedDonor.age} yrs</strong></div>
                  <div>Weight: <strong>{selectedDonor.weight} kg</strong></div>
                  <div>Hemoglobin: <strong>{selectedDonor.hemoglobin} g/dL</strong></div>
                  <div>Gender: <strong className="capitalize">{selectedDonor.gender}</strong></div>
                  <div>
                    Last Donation:{' '}
                    <strong>
                      {selectedDonor.lastDonationDate
                        ? String(selectedDonor.lastDonationDate).slice(0, 10)
                        : 'Never'}
                    </strong>
                  </div>
                  <div>
                    Available: <strong>{selectedDonor.availability ? 'Yes' : 'No'}</strong>
                  </div>
                </div>
                {selectedDonor.fullEligibility?.reasons?.length > 0 && (
                  <div className="pt-2 space-y-1">
                    {selectedDonor.fullEligibility.reasons.map((r, idx) => (
                      <p key={idx} className="text-amber-800">
                        • {r}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {/* Donation History */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-indigo-600" />
                  Donation History ({selectedDonor.donationHistory?.length ?? 0})
                </span>
                {!selectedDonor.donationHistory?.length ? (
                  <p className="text-slate-500">No donation records on file.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedDonor.donationHistory.map((h, i) => (
                      <div key={h._id || i} className="py-2 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-slate-900">{h.hospitalName}</span>
                          <span className="text-slate-500 ml-2">
                            {String(h.donatedAt).slice(0, 10)}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-semibold uppercase text-[10px]">
                          {h.bloodGroup} • {h.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Verification Actions in Modal */}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={actingId === selectedDonor._id}
                  onClick={() => handleVerify(selectedDonor._id, 'rejected')}
                  className="px-4 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                >
                  Reject Report
                </button>
                <button
                  type="button"
                  disabled={actingId === selectedDonor._id}
                  onClick={() => handleVerify(selectedDonor._id, 'verified')}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                >
                  Verify & Make Eligible
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
