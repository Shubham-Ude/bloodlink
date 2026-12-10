import React, { useState } from 'react';
import { Building2, Droplet, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest, setStoredToken } from '../lib/api';

export default function AuthView({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [resetStep, setResetStep] = useState('request'); // 'request' | 'confirm'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    hospitalName: '',
    address: 'Akurdi, Pune',
    lat: '18.6458',
    lng: '73.7582',
    resetCode: '',
    newPassword: '',
  });

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const fillDemoHospital = () => {
    setMode('login');
    setForm((prev) => ({
      ...prev,
      email: 'hospital@bloodlink.demo',
      password: 'Demo@1234',
    }));
    setError('');
    setInfoMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);

    try {
      if (mode === 'forgot') {
        if (resetStep === 'request') {
          const res = await apiRequest('/api/auth/forgot-password', {
            method: 'POST',
            body: {
              email: form.email,
              expectedRole: 'hospital',
            },
          });
          setResetStep('confirm');
          setInfoMsg(
            res.demoResetCode
              ? `${res.message} Sandbox Code: ${res.demoResetCode}`
              : res.message
          );
          if (res.demoResetCode) {
            updateField('resetCode', res.demoResetCode);
          }
        } else {
          const res = await apiRequest('/api/auth/reset-password', {
            method: 'POST',
            body: {
              email: form.email,
              code: form.resetCode,
              newPassword: form.newPassword,
            },
          });
          setMode('login');
          setResetStep('request');
          updateField('password', '');
          updateField('resetCode', '');
          updateField('newPassword', '');
          setInfoMsg(res.message);
        }
        return;
      }

      let data;
      if (mode === 'login') {
        data = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: form.email,
            password: form.password,
            expectedRole: 'hospital',
          },
        });
      } else {
        data = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            name: form.name,
            email: form.email,
            phone: form.phone,
            password: form.password,
            role: 'hospital',
            hospitalName: form.hospitalName,
            address: form.address,
            coordinates: [Number(form.lng), Number(form.lat)],
          },
        });
      }

      setStoredToken(data.token);
      onAuthenticated(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl grid md:grid-cols-2 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="p-8 bg-gradient-to-br from-rose-700 via-rose-800 to-slate-900 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold tracking-wide uppercase mb-6">
              <Droplet className="w-3.5 h-3.5" /> BloodLink Network
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white">
              Hospital Emergency Operations
            </h1>
            <p className="mt-3 text-sm text-rose-100/90 leading-relaxed">
              Create urgent blood requests, screen compatible donors via the deterministic Eligibility Rule Engine, verify donor medical reports, and receive live Socket.io acceptances.
            </p>
          </div>

          <div className="space-y-3 mt-8 text-xs text-rose-100/85">
            <div className="flex items-start gap-2.5 bg-black/20 p-3 rounded-xl">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
              <span>
                Role-protected portal: donor accounts cannot access hospital matching or dispatch controls.
              </span>
            </div>
            <div className="flex items-start gap-2.5 bg-black/20 p-3 rounded-xl">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>
                Privacy-first matching: donor phone, email, and exact GPS coordinates remain hidden until explicit donor acceptance.
              </span>
            </div>
          </div>
        </div>

        <div className="p-8 bg-white text-slate-900">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              {mode === 'forgot' ? (
                <KeyRound className="w-5 h-5 text-rose-600" />
              ) : (
                <Building2 className="w-5 h-5 text-rose-600" />
              )}
              <h2 className="text-xl font-bold">
                {mode === 'login'
                  ? 'Hospital Staff Sign In'
                  : mode === 'register'
                  ? 'Register Hospital'
                  : 'Reset Password'}
              </h2>
            </div>
            {mode !== 'forgot' && (
              <button
                type="button"
                onClick={fillDemoHospital}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-lg border border-rose-200 cursor-pointer"
              >
                Fill Sample Account
              </button>
            )}
          </div>

          {mode !== 'forgot' && (
            <div className="flex gap-2 mb-5 bg-slate-100 p-1 rounded-lg text-sm font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfoMsg('');
                }}
                className={`flex-1 py-1.5 rounded-md cursor-pointer transition ${
                  mode === 'login' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfoMsg('');
                }}
                className={`flex-1 py-1.5 rounded-md cursor-pointer transition ${
                  mode === 'register' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                }`}
              >
                Register Staff
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          {infoMsg && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
              {infoMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Coordinator Name
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => updateField('name', e.target.value)}
                    placeholder="Dr. Kavita Deshpande"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Hospital Name
                  </label>
                  <input
                    required
                    value={form.hospitalName}
                    onChange={(e) => updateField('hospitalName', e.target.value)}
                    placeholder="Sahyadri Emergency Medical Center"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Phone
                    </label>
                    <input
                      required
                      value={form.phone}
                      onChange={(e) => updateField('phone', e.target.value)}
                      placeholder="+91-9822001100"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Address
                    </label>
                    <input
                      required
                      value={form.address}
                      onChange={(e) => updateField('address', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Latitude
                    </label>
                    <input
                      required
                      type="number"
                      step="any"
                      value={form.lat}
                      onChange={(e) => updateField('lat', e.target.value)}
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
                      onChange={(e) => updateField('lng', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Staff Email
              </label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                placeholder="hospital@bloodlink.demo"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-600">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setResetStep('request');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  required
                  type="password"
                  value={form.password}
                  onChange={(e) => updateField('password', e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
            )}

            {mode === 'forgot' && resetStep === 'confirm' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    6-Digit Reset Code
                  </label>
                  <input
                    required
                    value={form.resetCode}
                    onChange={(e) => updateField('resetCode', e.target.value)}
                    placeholder="123456"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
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
                    value={form.newPassword}
                    onChange={(e) => updateField('newPassword', e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold rounded-lg text-sm transition cursor-pointer"
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign In to Dashboard'
                : mode === 'register'
                ? 'Create Hospital Account'
                : resetStep === 'request'
                ? 'Send Reset Code'
                : 'Reset Password'}
            </button>

            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setResetStep('request');
                  setError('');
                  setInfoMsg('');
                }}
                className="w-full py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
          </form>

          <p className="mt-4 text-[11px] text-slate-500 text-center">
            Demonstration uses fictional hospital and donor sample records only.
          </p>
        </div>
      </div>
    </div>
  );
}
