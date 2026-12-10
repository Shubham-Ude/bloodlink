import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';

const BLOOD_GROUPS = ['all', 'O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const STATUS_FILTERS = ['all', 'completed', 'scheduled', 'deferred', 'withdrawn'];

const RECORD_BADGE = {
  completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  scheduled: 'bg-sky-100 text-sky-800 border-sky-200',
  deferred: 'bg-amber-100 text-amber-800 border-amber-200',
  withdrawn: 'bg-orange-100 text-orange-800 border-orange-200',
};

export default function DonationRecordsPanel() {
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    completed: 0,
    scheduled: 0,
    deferred: 0,
    withdrawn: 0,
  });
  const [statusFilter, setStatusFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(
        `/api/hospitals/donations?status=${statusFilter}&bloodGroup=${encodeURIComponent(
          groupFilter
        )}`
      );
      setRecords(data.records || []);
      setSummary(data.summary || {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, groupFilter]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-rose-600" />
              <h2 className="text-lg font-bold text-slate-900">
                Historical & Past Donation Records
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Fetch and audit completed, scheduled, deferred, and withdrawn donation records across verified donors.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchRecords}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Fetch Old Records
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-5 pt-4 border-t border-slate-100">
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Total Records</p>
            <p className="text-xl font-bold text-slate-900 mt-0.5">{summary.total ?? 0}</p>
          </div>
          <div className="bg-emerald-50/60 rounded-xl p-3 border border-emerald-100">
            <p className="text-[11px] font-semibold uppercase text-emerald-700">Completed</p>
            <p className="text-xl font-bold text-emerald-800 mt-0.5">{summary.completed ?? 0}</p>
          </div>
          <div className="bg-sky-50/60 rounded-xl p-3 border border-sky-100">
            <p className="text-[11px] font-semibold uppercase text-sky-700">Scheduled</p>
            <p className="text-xl font-bold text-sky-800 mt-0.5">{summary.scheduled ?? 0}</p>
          </div>
          <div className="bg-amber-50/60 rounded-xl p-3 border border-amber-100">
            <p className="text-[11px] font-semibold uppercase text-amber-700">Deferred</p>
            <p className="text-xl font-bold text-amber-800 mt-0.5">{summary.deferred ?? 0}</p>
          </div>
          <div className="bg-orange-50/60 rounded-xl p-3 border border-orange-100">
            <p className="text-[11px] font-semibold uppercase text-orange-700">Withdrawn</p>
            <p className="text-xl font-bold text-orange-800 mt-0.5">{summary.withdrawn ?? 0}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
          >
            {BLOOD_GROUPS.map((bg) => (
              <option key={bg} value={bg}>
                {bg === 'all' ? 'All Blood Groups' : `Blood Group: ${bg}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {error}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        {loading && records.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Fetching donation records...
          </div>
        ) : records.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No donation records match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Donor</th>
                  <th className="px-4 py-3">Blood Group</th>
                  <th className="px-4 py-3">Hospital / Center</th>
                  <th className="px-4 py-3">Units</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r, idx) => (
                  <tr key={r._id || idx} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-slate-700">
                      {r.donatedAt ? String(r.donatedAt).slice(0, 10) : '—'}
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">{r.donorName}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                        {r.bloodGroup}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.hospitalName}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{r.units}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase ${
                          RECORD_BADGE[r.status] || RECORD_BADGE.completed
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
