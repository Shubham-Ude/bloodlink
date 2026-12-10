import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export default function HospitalProfilePanel({ session, onProfileUpdated }) {
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [pwStatus, setPwStatus] = useState({ loading: false, error: '', success: '' });

  const [form, setForm] = useState({
    name: session.user?.name || '',
    phone: session.user?.phone || '',
    hospitalName: session.profile?.hospitalName || '',
    address: session.profile?.address || '',
    lat: String(session.profile?.location?.coordinates?.[1] ?? 18.6458),
    lng: String(session.profile?.location?.coordinates?.[0] ?? 73.7582),
  });

  const loadHospitalProfile = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/api/hospitals/me');
      setProfileData(data);
      setForm({
        name: data.user?.name || '',
        phone: data.user?.phone || '',
        hospitalName: data.profile?.hospitalName || '',
        address: data.profile?.address || '',
        lat: String(data.profile?.location?.coordinates?.[1] ?? 18.6458),
        lng: String(data.profile?.location?.coordinates?.[0] ?? 73.7582),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHospitalProfile();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const data = await apiRequest('/api/hospitals/me', {
        method: 'PUT',
        body: {
          name: form.name,
          phone: form.phone,
          hospitalName: form.hospitalName,
          address: form.address,
          coordinates: [Number(form.lng), Number(form.lat)],
        },
      });
      setProfileData((prev) => ({
        ...prev,
        user: data.user,
        profile: data.profile,
      }));
      onProfileUpdated({ user: data.user, profile: data.profile });
      setEditing(false);
      setSuccess('Hospital profile updated successfully.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const user = profileData?.user || session.user;
  const hospital = profileData?.profile || session.profile;
  const stats = profileData?.stats || {};

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
              <Building2 className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl font-bold text-slate-900">
                  {hospital?.hospitalName}
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {hospital?.verificationStatus || 'verified'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Hospital Operations Account • Role: {user?.role}
              </p>
            </div>
          </div>

          {!editing ? (
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                setSuccess('');
                setError('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Profile
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>

        {/* Operational KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-100">
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Total Requests</p>
            <p className="text-xl font-bold text-slate-900 mt-0.5">
              {loading ? '—' : stats.totalRequests ?? 0}
            </p>
          </div>
          <div className="bg-emerald-50/60 rounded-xl p-3 border border-emerald-100">
            <p className="text-[11px] font-semibold uppercase text-emerald-700">Fulfilled</p>
            <p className="text-xl font-bold text-emerald-800 mt-0.5">
              {loading ? '—' : stats.fulfilledRequests ?? 0}
            </p>
          </div>
          <div className="bg-sky-50/60 rounded-xl p-3 border border-sky-100">
            <p className="text-[11px] font-semibold uppercase text-sky-700">Verified Donors</p>
            <p className="text-xl font-bold text-sky-800 mt-0.5">
              {loading ? '—' : stats.verifiedDonors ?? 0}
            </p>
          </div>
          <div className="bg-amber-50/60 rounded-xl p-3 border border-amber-100">
            <p className="text-[11px] font-semibold uppercase text-amber-700">Pending Reports</p>
            <p className="text-xl font-bold text-amber-800 mt-0.5">
              {loading ? '—' : stats.pendingDonors ?? 0}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          {success}
        </div>
      )}

      {/* Profile View or Edit Form */}
      {!editing ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs grid sm:grid-cols-2 gap-6 text-sm">
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Staff Coordinator Details
            </h3>
            <div className="flex items-start gap-3">
              <User className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Coordinator Name</p>
                <p className="font-semibold text-slate-900">{user?.name}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Email</p>
                <p className="font-semibold text-slate-900">{user?.email}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Contact Phone</p>
                <p className="font-semibold text-slate-900">{user?.phone}</p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Hospital Location & Identity
            </h3>
            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Hospital Name</p>
                <p className="font-semibold text-slate-900">{hospital?.hospitalName}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Address</p>
                <p className="font-semibold text-slate-900">{hospital?.address}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-slate-400 mt-0.5" />
              <div>
                <p className="text-xs text-slate-500">Geo Coordinates (Lat, Lng)</p>
                <p className="font-mono text-xs font-semibold text-slate-800">
                  {hospital?.location?.coordinates?.[1]?.toFixed(4)},{' '}
                  {hospital?.location?.coordinates?.[0]?.toFixed(4)}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Edit Hospital Profile</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Coordinator Name
              </label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Contact Phone
              </label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Hospital Name
              </label>
              <input
                required
                value={form.hospitalName}
                onChange={(e) => setForm((p) => ({ ...p, hospitalName: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Hospital Address
              </label>
              <input
                required
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Latitude
              </label>
              <input
                required
                type="number"
                step="any"
                value={form.lat}
                onChange={(e) => setForm((p) => ({ ...p, lat: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Longitude
              </label>
              <input
                required
                type="number"
                step="any"
                value={form.lng}
                onChange={(e) => setForm((p) => ({ ...p, lng: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Hospital Profile'}
            </button>
          </div>
        </form>
      )}

      {/* Change Password Card */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setPwStatus({ loading: true, error: '', success: '' });
          try {
            const res = await apiRequest('/api/auth/change-password', {
              method: 'POST',
              body: pwForm,
            });
            setPwForm({ currentPassword: '', newPassword: '' });
            setPwStatus({ loading: false, error: '', success: res.message });
          } catch (err) {
            setPwStatus({ loading: false, error: err.message, success: '' });
          }
        }}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-rose-600" />
          <h3 className="text-base font-bold text-slate-900">Change Account Password</h3>
        </div>
        {pwStatus.error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {pwStatus.error}
          </div>
        )}
        {pwStatus.success && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
            {pwStatus.success}
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Current Password
            </label>
            <input
              required
              type="password"
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm((p) => ({ ...p, currentPassword: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              New Password (min 6 chars)
            </label>
            <input
              required
              type="password"
              minLength={6}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm((p) => ({ ...p, newPassword: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={pwStatus.loading}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            {pwStatus.loading ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </div>
  );
}
