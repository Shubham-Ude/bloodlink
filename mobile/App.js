import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AlertsScreen from './src/screens/AlertsScreen';
import AuthScreen from './src/screens/AuthScreen';
import ChatScreen from './src/screens/ChatScreen';
import DonorAccountScreen from './src/screens/DonorAccountScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import {
  apiRequest,
  createDonorSocket,
  loadSessionConfig,
  setAuthToken,
} from './src/services/api';
import {
  startSignificantMovementTracking,
  stopSignificantMovementTracking,
} from './src/services/backgroundLocation';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null);
  const [activeTab, setActiveTab] = useState('alerts');
  const [inbox, setInbox] = useState([]);
  const [donationHistory, setDonationHistory] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [liveAlertBanner, setLiveAlertBanner] = useState('');
  const [activeChatMatchId, setActiveChatMatchId] = useState(null);
  const [socketInstance, setSocketInstance] = useState(null);
  const sessionRef = useRef(null);
  sessionRef.current = session;

  const readCurrentGpsQuick = useCallback(async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') return null;

      const pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((resolve) => setTimeout(() => resolve(null), 1800)),
      ]);
      if (!pos?.coords) return null;
      return {
        coordinates: [
          Number(pos.coords.longitude.toFixed(5)),
          Number(pos.coords.latitude.toFixed(5)),
        ],
        accuracyMeters: Number(pos.coords.accuracy || 0),
      };
    } catch {
      return null;
    }
  }, []);

  const refreshDonorData = useCallback(async () => {
    setRefreshing(true);
    try {
      const [meData, reqData] = await Promise.all([
        apiRequest('/api/donors/me'),
        apiRequest('/api/donors/requests'),
      ]);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              user: meData.user,
              profile: meData.profile,
              eligibility: meData.eligibility,
            }
          : prev
      );
      setInbox(reqData.inbox || []);
      setDonationHistory(reqData.donationHistory || []);
    } catch (err) {
      console.warn('Refresh donor data failed:', err.message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const hardTimeout = setTimeout(() => {
      if (active) setBooting(false);
    }, 5000);

    loadSessionConfig()
      .then(async ({ token }) => {
        if (!active || !token) return;
        const data = await apiRequest('/api/auth/me', { token, timeoutMs: 3500 });
        if (!active) return;
        if (data.user?.role === 'donor') {
          setSession({
            token,
            user: data.user,
            profile: data.profile,
            eligibility: data.eligibility,
          });
        } else {
          await setAuthToken(null);
        }
      })
      .catch(async (err) => {
        // Clear token only when explicitly rejected; keep config fast on offline/timeout
        if (err?.message && !err.message.includes('timed out')) {
          await setAuthToken(null).catch(() => {});
        }
      })
      .finally(() => {
        clearTimeout(hardTimeout);
        if (active) setBooting(false);
      });

    return () => {
      active = false;
      clearTimeout(hardTimeout);
    };
  }, []);

  useEffect(() => {
    if (!session?.token) return;

    refreshDonorData();

    // Sync fresh foreground GPS on app open / login when permitted
    if (sessionRef.current?.profile?.locationPermission !== false) {
      readCurrentGpsQuick().then((gps) => {
        if (!gps) return;
        apiRequest('/api/donors/availability', {
          method: 'PATCH',
          body: {
            coordinates: gps.coordinates,
            accuracyMeters: gps.accuracyMeters,
            source: 'gps_foreground',
          },
        }).catch(() => {});
      });
      if (sessionRef.current?.profile?.availability !== false) {
        startSignificantMovementTracking({ requestPermission: false }).catch(() => {});
      }
    }

    const socket = createDonorSocket(session.token);
    setSocketInstance(socket);

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('location:ping', async (payload = {}) => {
      const gps =
        sessionRef.current?.profile?.locationPermission !== false
          ? await readCurrentGpsQuick()
          : null;
      socket.emit('location:pong', {
        requestId: payload.requestId,
        coordinates: gps?.coordinates || sessionRef.current?.profile?.location?.coordinates,
        accuracyMeters: gps?.accuracyMeters ?? null,
      });
    });

    socket.on('request:new_alert', (payload) => {
      setLiveAlertBanner(
        `URGENT ${payload.bloodGroup} needed at ${payload.hospitalName} (${payload.distanceKm} km)`
      );
      refreshDonorData();
    });

    socket.on('request:status_updated', () => {
      refreshDonorData();
    });

    socket.on('donor:verification_updated', (payload) => {
      setLiveAlertBanner(
        payload.verificationStatus === 'verified'
          ? `Verified by ${payload.verifiedByHospitalName || 'Hospital'} — you are now eligible!`
          : `Hospital verification updated: ${payload.verificationStatus}`
      );
      refreshDonorData();
    });

    socket.on('match:chat_message', (payload) => {
      if (payload.message?.senderRole === 'hospital') {
        setLiveAlertBanner(
          `Message from ${payload.message.senderName}: ${payload.message.text}`
        );
      }
      refreshDonorData();
    });

    socket.on('match:journey_updated', () => {
      refreshDonorData();
    });

    socket.on('match:chat_closed', () => {
      setLiveAlertBanner('Donation completed — chat closed and transcript archived.');
      refreshDonorData();
    });

    return () => {
      socket.disconnect();
      setSocketInstance(null);
      setSocketConnected(false);
    };
  }, [session?.token, refreshDonorData]);

  const handleLogout = async () => {
    await stopSignificantMovementTracking();
    await setAuthToken(null);
    setSession(null);
    setActiveChatMatchId(null);
    setInbox([]);
    setDonationHistory([]);
  };

  if (booting) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.center}>
          <ActivityIndicator size="large" color="#e11d48" />
          <Text style={styles.bootText}>Loading BloodLink Donor App...</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const activeChatItem = activeChatMatchId
    ? inbox.find((i) => String(i.matchId) === String(activeChatMatchId)) || null
    : null;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar style="dark" />
        {!session ? (
          <AuthScreen onAuthenticated={setSession} />
        ) : activeChatItem ? (
          <ChatScreen
            item={activeChatItem}
            socket={socketInstance}
            onBack={() => {
              setActiveChatMatchId(null);
              refreshDonorData();
            }}
            onMessagesUpdated={refreshDonorData}
          />
        ) : (
          <View style={styles.appWrap}>
            {/* Top Bar */}
            <View style={styles.topBar}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.topTitle}>BloodLink Donor</Text>
                <Text style={styles.topSub} numberOfLines={1}>
                  {session.user?.name} • {session.profile?.bloodGroup} •{' '}
                  {socketConnected ? 'Live' : 'Offline'}
                </Text>
              </View>
              <View style={styles.topActions}>
                <TouchableOpacity
                  style={[
                    styles.topTabBtn,
                    activeTab === 'profile' && styles.topTabBtnActive,
                  ]}
                  onPress={() => setActiveTab('profile')}
                >
                  <Text
                    style={[
                      styles.topTabText,
                      activeTab === 'profile' && styles.topTabTextActive,
                    ]}
                  >
                    Profile
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
                  <Text style={styles.logoutText}>Sign Out</Text>
                </TouchableOpacity>
              </View>
            </View>

            {Boolean(liveAlertBanner) && (
              <TouchableOpacity
                style={styles.liveBanner}
                onPress={() => {
                  setLiveAlertBanner('');
                  setActiveTab('alerts');
                }}
              >
                <Text style={styles.liveBannerText}>{liveAlertBanner}</Text>
                <Text style={styles.liveBannerDismiss}>Tap to view</Text>
              </TouchableOpacity>
            )}

            <View style={styles.content}>
              {activeTab === 'alerts' && (
                <AlertsScreen
                  inbox={inbox}
                  eligibility={session.eligibility}
                  refreshing={refreshing}
                  onRefresh={refreshDonorData}
                  onResponded={refreshDonorData}
                  onOpenChat={(item) => setActiveChatMatchId(item.matchId)}
                />
              )}
              {activeTab === 'profile' && (
                <DonorAccountScreen
                  user={session.user}
                  profile={session.profile}
                  eligibility={session.eligibility}
                  onLogout={handleLogout}
                  onUpdated={(updated) => {
                    setSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            user: updated.user || prev.user,
                            profile: updated.profile,
                            eligibility: updated.eligibility,
                          }
                        : prev
                    );
                  }}
                />
              )}
              {activeTab === 'eligibility' && (
                <ProfileScreen
                  profile={session.profile}
                  eligibility={session.eligibility}
                  onUpdated={(updated) => {
                    setSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            user: updated.user || prev.user,
                            profile: updated.profile,
                            eligibility: updated.eligibility,
                          }
                        : prev
                    );
                  }}
                />
              )}
              {activeTab === 'history' && (
                <HistoryScreen
                  inbox={inbox}
                  donationHistory={donationHistory}
                  refreshing={refreshing}
                  onRefresh={refreshDonorData}
                />
              )}
            </View>

            {/* Bottom Tab Bar */}
            <View style={styles.tabBar}>
              <TouchableOpacity
                style={[styles.tabItem, activeTab === 'alerts' && styles.tabItemActive]}
                onPress={() => setActiveTab('alerts')}
              >
                <Text
                  style={[styles.tabText, activeTab === 'alerts' && styles.tabTextActive]}
                >
                  Alerts ({inbox.filter((i) => i.responseStatus === 'notified').length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabItem, activeTab === 'eligibility' && styles.tabItemActive]}
                onPress={() => setActiveTab('eligibility')}
              >
                <Text
                  style={[styles.tabText, activeTab === 'eligibility' && styles.tabTextActive]}
                >
                  Eligibility
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabItem, activeTab === 'history' && styles.tabItemActive]}
                onPress={() => setActiveTab('history')}
              >
                <Text
                  style={[styles.tabText, activeTab === 'history' && styles.tabTextActive]}
                >
                  Status & History
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  bootText: {
    marginTop: 10,
    color: '#475569',
    fontSize: 13,
  },
  appWrap: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  topTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#be123c',
  },
  topSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 1,
  },
  logoutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topTabBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  topTabBtnActive: {
    backgroundColor: '#fff1f2',
    borderColor: '#fda4af',
  },
  topTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  topTabTextActive: {
    color: '#be123c',
  },
  logoutText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  liveBanner: {
    backgroundColor: '#be123c',
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liveBannerText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  liveBannerDismiss: {
    color: '#ffe4e6',
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 8,
  },
  content: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 6,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabItemActive: {
    backgroundColor: '#fff1f2',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  tabTextActive: {
    color: '#be123c',
  },
});
