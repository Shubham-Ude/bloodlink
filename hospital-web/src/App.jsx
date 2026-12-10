import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Building2,
  ClipboardCheck,
  Droplet,
  History,
  LogOut,
  MessageSquare,
  Plus,
  Radar,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import AuthView from './components/AuthView';
import CreateRequestModal from './components/CreateRequestModal';
import DonationRecordsPanel from './components/DonationRecordsPanel';
import DonorVerificationPanel from './components/DonorVerificationPanel';
import HospitalProfilePanel from './components/HospitalProfilePanel';
import MatchDetailsPanel from './components/MatchDetailsPanel';
import MessagesPage from './components/MessagesPage';
import { apiRequest, getStoredToken, setStoredToken } from './lib/api';
import { createHospitalSocket } from './lib/socket';

export default function App() {
  const [session, setSession] = useState(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [requests, setRequests] = useState([]);
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [matchDetails, setMatchDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [liveToast, setLiveToast] = useState('');
  const [activeSection, setActiveSection] = useState('requests');
  const [verificationDonors, setVerificationDonors] = useState([]);
  const [verificationCounts, setVerificationCounts] = useState({ pending: 0, verified: 0, rejected: 0 });
  const [verificationFilter, setVerificationFilter] = useState('pending');
  const [loadingVerification, setLoadingVerification] = useState(false);
  const [partnerRelays, setPartnerRelays] = useState([]);
  const [socketInstance, setSocketInstance] = useState(null);
  const [chatSelection, setChatSelection] = useState(null);
  const [sidebarConfirmCancelId, setSidebarConfirmCancelId] = useState(null);

  const selectedIdRef = useRef(null);
  selectedIdRef.current = selectedRequestId;

  const verificationFilterRef = useRef('pending');
  verificationFilterRef.current = verificationFilter;

  const loadDonorQueue = useCallback(async (filter = verificationFilterRef.current) => {
    setLoadingVerification(true);
    try {
      const data = await apiRequest(`/api/hospitals/donors?status=${filter}`);
      setVerificationDonors(data.donors || []);
      setVerificationCounts(data.counts || { pending: 0, verified: 0, rejected: 0 });
    } catch (err) {
      console.error('Failed to load donor verification queue:', err);
    } finally {
      setLoadingVerification(false);
    }
  }, []);

  const loadRequests = useCallback(async () => {
    const data = await apiRequest('/api/requests');
    const list = data.requests || [];
    setRequests(list);
    if (list.length > 0 && !selectedIdRef.current) {
      setSelectedRequestId(list[0]._id);
    }
  }, []);

  const loadMatchDetails = useCallback(async (requestId) => {
    if (!requestId) return;
    setLoadingDetails(true);
    try {
      const data = await apiRequest(`/api/requests/${requestId}/matches`);
      setMatchDetails(data);
    } catch (err) {
      console.error('Failed to load match details:', err);
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  const loadPartnerRelays = useCallback(async () => {
    try {
      const data = await apiRequest('/api/hospitals/relays');
      setPartnerRelays(data.relays || []);
    } catch (err) {
      console.error('Failed to load partner relays:', err);
    }
  }, []);

  // Restore session on mount
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }

    apiRequest('/api/auth/me')
      .then((data) => {
        if (data.user?.role !== 'hospital') {
          setStoredToken(null);
          return;
        }
        setSession({ token, user: data.user, profile: data.profile });
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setBootstrapping(false));
  }, []);

  // Load requests & establish Socket.io connection when authenticated
  useEffect(() => {
    if (!session?.token) return;

    loadRequests();
    loadDonorQueue();
    loadPartnerRelays();

    const socket = createHospitalSocket(session.token);
    setSocketInstance(socket);
    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('donor:pending_verification', (payload) => {
      setLiveToast(
        `New donor report awaiting verification: ${payload.name} (${payload.bloodGroup})`
      );
      loadDonorQueue();
    });

    socket.on('donor:verification_updated', () => {
      loadDonorQueue();
    });

    socket.on('match:journey_updated', (payload) => {
      setLiveToast(
        `Donor update: ${payload.match?.donorDetails?.name || 'Donor'} is now ${payload.match?.fulfillmentStage}`
      );
      loadRequests();
      if (selectedIdRef.current === payload.requestId) {
        loadMatchDetails(payload.requestId);
      }
    });

    socket.on('hospital:overflow_relay', (payload) => {
      setLiveToast(
        `Partner Relay Alert: ${payload.originHospitalName} needs ${payload.bloodGroup} (${payload.units} unit(s), ${payload.distanceKm} km away)`
      );
      loadPartnerRelays();
    });

    socket.on('match:response_updated', (payload) => {
      const statusWord = payload.match?.responseStatus === 'accepted' ? 'ACCEPTED' : 'DECLINED';
      setLiveToast(
        `Live update: Donor ${statusWord} request (${payload.acceptedUnits}/${payload.units} units fulfilled)`
      );
      loadRequests();
      if (selectedIdRef.current === payload.requestId) {
        loadMatchDetails(payload.requestId);
      }
    });

    socket.on('request:tier_escalated', (payload) => {
      setLiveToast(
        `Escalation: Expanded to Tier ${payload.currentTier} (${payload.currentRadiusKm} km) — ${payload.notifiedCount} donor(s) notified`
      );
      loadRequests();
      if (selectedIdRef.current === payload.requestId) {
        loadMatchDetails(payload.requestId);
      }
    });

    socket.on('request:status_updated', (payload) => {
      loadRequests();
      if (selectedIdRef.current === payload.requestId) {
        loadMatchDetails(payload.requestId);
      }
    });

    return () => {
      socket.disconnect();
      setSocketInstance(null);
      setSocketConnected(false);
    };
  }, [session?.token, loadRequests, loadMatchDetails, loadDonorQueue, loadPartnerRelays]);

  useEffect(() => {
    if (session?.token) {
      loadDonorQueue(verificationFilter);
    }
  }, [session?.token, verificationFilter, loadDonorQueue]);

  useEffect(() => {
    if (session?.token && selectedRequestId) {
      loadMatchDetails(selectedRequestId);
    }
  }, [session?.token, selectedRequestId, loadMatchDetails]);

  useEffect(() => {
    if (!liveToast) return;
    const t = setTimeout(() => setLiveToast(''), 6000);
    return () => clearTimeout(t);
  }, [liveToast]);

  const handleEscalate = async (requestId) => {
    setEscalating(true);
    try {
      await apiRequest(`/api/requests/${requestId}/escalate`, { method: 'POST' });
      await Promise.all([loadRequests(), loadMatchDetails(requestId)]);
    } finally {
      setEscalating(false);
    }
  };

  const handleCancelRequest = async (requestId, reason) => {
    await apiRequest(`/api/requests/${requestId}/cancel`, {
      method: 'PATCH',
      body: reason ? { reason } : {},
    });
    await Promise.all([loadRequests(), loadMatchDetails(requestId)]);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setSession(null);
    setRequests([]);
    setSelectedRequestId(null);
    setMatchDetails(null);
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Initializing BloodLink Hospital Dashboard...
      </div>
    );
  }

  if (!session) {
    return <AuthView onAuthenticated={setSession} />;
  }

  const activeCount = requests.filter((r) =>
    ['open', 'matching', 'partially_fulfilled'].includes(r.status)
  ).length;
  const fulfilledCount = requests.filter((r) => r.status === 'fulfilled').length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
              <Droplet className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 leading-tight">
                BloodLink Hospital Dashboard
              </h1>
              <p className="text-xs text-slate-500 flex items-center gap-1">
                <Building2 className="w-3 h-3" />
                {session.profile?.hospitalName || session.user.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                socketConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
            >
              {socketConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5" /> Live Socket.io
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" /> Offline
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Emergency Request
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 border-t border-slate-100 flex items-center gap-2 py-2">
          <button
            type="button"
            onClick={() => setActiveSection('requests')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'requests'
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            Emergency Requests ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('verification')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'verification'
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Donors & Verification
            {verificationCounts.pending > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                {verificationCounts.pending}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('donations')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'donations'
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Donation Records
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('messages')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'messages'
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Messages
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('profile')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeSection === 'profile'
                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Hospital Profile
          </button>
        </div>
      </header>

      {/* Live Socket Notification Banner */}
      {liveToast && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-md flex items-center justify-between text-sm font-medium">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 animate-pulse" />
              <span>{liveToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast('')}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {activeSection === 'donations' ? (
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
          <DonationRecordsPanel />
        </main>
      ) : activeSection === 'messages' ? (
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
          <MessagesPage
            requests={requests}
            initialSelection={chatSelection}
            socket={socketInstance}
          />
        </main>
      ) : activeSection === 'profile' ? (
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
          <HospitalProfilePanel
            session={session}
            onProfileUpdated={({ user, profile }) =>
              setSession((prev) => (prev ? { ...prev, user, profile } : prev))
            }
          />
        </main>
      ) : activeSection === 'verification' ? (
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
          <DonorVerificationPanel
            donors={verificationDonors}
            counts={verificationCounts}
            statusFilter={verificationFilter}
            onFilterChange={setVerificationFilter}
            onRefresh={() => loadDonorQueue(verificationFilter)}
            loading={loadingVerification}
          />
        </main>
      ) : (
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 grid lg:grid-cols-12 gap-6 flex-1">
        {/* Left Sidebar: Requests List */}
        <div className="lg:col-span-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Active Requests</p>
              <p className="text-2xl font-bold text-rose-600 mt-0.5">{activeCount}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Fulfilled</p>
              <p className="text-2xl font-bold text-emerald-600 mt-0.5">{fulfilledCount}</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Emergency Requests ({requests.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  loadRequests();
                  if (selectedRequestId) loadMatchDetails(selectedRequestId);
                }}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {requests.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No emergency blood requests yet. Click &ldquo;New Emergency Request&rdquo; to dispatch one.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
                {requests.map((req) => {
                  const isSelected = req._id === selectedRequestId;
                  return (
                    <button
                      key={req._id}
                      type="button"
                      onClick={() => setSelectedRequestId(req._id)}
                      className={`w-full text-left p-4 transition cursor-pointer ${
                        isSelected ? 'bg-rose-50/80 border-l-4 border-l-rose-600' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-xs">
                            {req.bloodGroup}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {req.acceptedUnits}/{req.units} unit(s)
                          </span>
                        </div>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {req.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Tier {req.currentTier} ({req.currentRadiusKm} km)
                        </span>
                        <span>
                          {req.matchStats?.notified ?? 0} notified •{' '}
                          {req.matchStats?.accepted ?? 0} accepted
                        </span>
                      </div>
                      {req.status !== 'cancelled' &&
                        (req.matchStats?.donated ?? 0) < req.units && (
                          <div
                            className="mt-2 flex items-center justify-end gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {sidebarConfirmCancelId === req._id ? (
                              <>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSidebarConfirmCancelId(null);
                                    handleCancelRequest(
                                      req._id,
                                      'Cancelled from hospital request list'
                                    );
                                  }}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold"
                                >
                                  Confirm Cancel
                                </span>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSidebarConfirmCancelId(null);
                                  }}
                                  className="inline-flex items-center px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-600 text-[10px] font-semibold"
                                >
                                  Keep
                                </span>
                              </>
                            ) : (
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSidebarConfirmCancelId(req._id);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.stopPropagation();
                                    setSidebarConfirmCancelId(req._id);
                                  }
                                }}
                                className="inline-flex items-center px-2 py-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-semibold"
                              >
                                Cancel Request
                              </span>
                            )}
                          </div>
                        )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {partnerRelays.length > 0 && (
            <div className="bg-amber-50 rounded-2xl border border-amber-200 overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-amber-200">
                <h2 className="text-xs font-bold uppercase text-amber-900">
                  Incoming Partner Hospital Relays ({partnerRelays.length})
                </h2>
              </div>
              <div className="divide-y divide-amber-200/70">
                {partnerRelays.map((r) => (
                  <div key={r._id} className="p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-950">
                        {r.originHospitalName}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold">
                        {r.bloodGroup}
                      </span>
                    </div>
                    <p className="text-amber-900 mt-1">
                      {r.acceptedUnits}/{r.units} units • {r.urgency.toUpperCase()} •{' '}
                      {r.distanceKm} km away
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Main Panel: Match & Screening Details */}
        <div className="lg:col-span-8">
          <MatchDetailsPanel
            details={matchDetails}
            loading={loadingDetails}
            onEscalate={handleEscalate}
            onCancelRequest={handleCancelRequest}
            onReloadRequest={(id) => {
              loadRequests();
              loadMatchDetails(id);
            }}
            onOpenChat={(requestId, matchId) => {
              setChatSelection({ requestId, matchId });
              setActiveSection('messages');
            }}
            escalating={escalating}
          />
        </div>
      </main>
      )}

      {showCreateModal && (
        <CreateRequestModal
          hospitalProfile={session.profile}
          onClose={() => setShowCreateModal(false)}
          onCreated={(created) => {
            setShowCreateModal(false);
            setSelectedRequestId(created._id);
            loadRequests();
            loadMatchDetails(created._id);
          }}
        />
      )}
    </div>
  );
}
