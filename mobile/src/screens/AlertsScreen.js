import * as Location from 'expo-location';
import React, { useState } from 'react';
import {
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest } from '../services/api';

const URGENCY_COLORS = {
  critical: { bg: '#ffe4e6', text: '#be123c' },
  high: { bg: '#fef3c7', text: '#b45309' },
  medium: { bg: '#e0f2fe', text: '#0369a1' },
};

const STAGE_LABELS = {
  accepted: 'Accepted — Ready to travel',
  en_route: 'On the Way to Hospital',
  arrived: 'Checked In / Arrived',
  donated: 'Donation Completed',
  deferred: 'Deferred at Hospital Exam',
  withdrawn: 'Withdrawn by Donor',
};

export default function AlertsScreen({
  inbox,
  eligibility,
  refreshing,
  onRefresh,
  onResponded,
  onOpenChat,
}) {
  const [actingId, setActingId] = useState(null);
  const [revealedPinByMatch, setRevealedPinByMatch] = useState({});
  const [withdrawConfirmId, setWithdrawConfirmId] = useState(null);
  const [withdrawReason, setWithdrawReason] = useState('Unable to reach hospital in time');

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const submitResponse = async (requestId, decision) => {
    setActingId(requestId);
    try {
      let body = { decision };
      if (decision === 'accepted') {
        try {
          const perm = await Location.getForegroundPermissionsAsync();
          if (perm.status === 'granted') {
            const pos = await Promise.race([
              Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
              new Promise((resolve) => setTimeout(() => resolve(null), 1800)),
            ]);
            if (pos?.coords) {
              body.coordinates = [
                Number(pos.coords.longitude.toFixed(5)),
                Number(pos.coords.latitude.toFixed(5)),
              ];
              body.accuracyMeters = Number(pos.coords.accuracy || 0);
            }
          }
        } catch {
          // Proceed with stored coordinates if GPS read fails
        }
      }

      const res = await apiRequest(`/api/requests/${requestId}/respond`, {
        method: 'POST',
        body,
      });
      showAlert(
        decision === 'accepted' ? 'Request Accepted' : 'Request Declined',
        res.message
      );
      await onResponded();
    } catch (err) {
      showAlert('Action Failed', err.message);
      await onResponded();
    } finally {
      setActingId(null);
    }
  };

  const confirmDecision = (item, decision) => {
    const title = decision === 'accepted' ? 'Confirm Donation Acceptance' : 'Decline Request';
    const msg =
      decision === 'accepted'
        ? `Accept ${item.bloodGroup} request from ${item.hospitalName}? Your name, phone, email, and exact location will be shared with the hospital.`
        : `Decline this request from ${item.hospitalName}? Your contact details will remain private.`;

    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n\n${msg}`)) {
        submitResponse(item.requestId, decision);
      }
      return;
    }

    Alert.alert(title, msg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: decision === 'accepted' ? 'Accept & Share Contact' : 'Decline',
        style: decision === 'accepted' ? 'default' : 'destructive',
        onPress: () => submitResponse(item.requestId, decision),
      },
    ]);
  };

  const updateJourney = async (requestId, stage) => {
    setActingId(requestId);
    try {
      await apiRequest(`/api/requests/${requestId}/journey`, {
        method: 'PATCH',
        body: { stage },
      });
      await onResponded();
    } catch (err) {
      showAlert('Journey Update Failed', err.message);
    } finally {
      setActingId(null);
    }
  };

  const performWithdraw = async (item) => {
    setActingId(item.requestId);
    try {
      const res = await apiRequest(`/api/requests/${item.requestId}/withdraw`, {
        method: 'POST',
        body: {
          reason: withdrawReason.trim() || 'Unable to complete donation midway',
        },
      });
      setWithdrawConfirmId(null);
      showAlert('Request Cancelled Midway', res.message);
      await onResponded();
    } catch (err) {
      showAlert('Cancel Failed', err.message);
    } finally {
      setActingId(null);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.sectionHeader}>
        <Text style={styles.heading}>Emergency Alerts ({inbox.length})</Text>
        <Text style={styles.subtext}>
          Matched by blood compatibility, preliminary eligibility, and distance tier.
        </Text>
      </View>

      {eligibility && !eligibility.eligible && (
        <View style={styles.cooldownBanner}>
          <Text style={styles.cooldownTitle}>Currently Not Eligible for New Alerts</Text>
          {eligibility.reasons?.map((r, i) => (
            <Text key={i} style={styles.cooldownText}>
              • {r}
            </Text>
          ))}
        </View>
      )}

      {inbox.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Active Emergency Alerts</Text>
          <Text style={styles.emptyText}>
            Keep availability enabled in your Eligibility tab to receive real-time hospital blood alerts.
          </Text>
        </View>
      ) : (
        inbox.map((item) => {
          const urgencyStyle = URGENCY_COLORS[item.urgency] || URGENCY_COLORS.high;
          const isPendingResponse = item.responseStatus === 'notified';
          const isClosed =
            item.requestStatus === 'cancelled' || item.requestStatus === 'fulfilled';
          const canAccept = Boolean(eligibility?.eligible);
          const hasMission =
            item.responseStatus === 'accepted' || item.responseStatus === 'withdrawn';
          const chatLocked =
            ['donated', 'deferred', 'withdrawn'].includes(item.fulfillmentStage) ||
            item.requestStatus === 'cancelled';

          return (
            <View key={item.matchId} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.groupBadge}>
                  <Text style={styles.groupBadgeText}>{item.bloodGroup}</Text>
                </View>
                <View style={styles.headerMid}>
                  <Text style={styles.hospitalName}>{item.hospitalName}</Text>
                  <Text style={styles.hospitalAddr} numberOfLines={2}>
                    {item.hospitalAddress}
                  </Text>
                </View>
                <View style={[styles.urgencyPill, { backgroundColor: urgencyStyle.bg }]}>
                  <Text style={[styles.urgencyText, { color: urgencyStyle.text }]}>
                    {item.urgency.toUpperCase()}
                  </Text>
                </View>
              </View>

              <View style={styles.pillRow}>
                <View style={styles.infoChip}>
                  <Text style={styles.infoChipText}>
                    {item.acceptedUnits}/{item.units} unit(s)
                  </Text>
                </View>
                <View style={styles.infoChip}>
                  <Text style={styles.infoChipText}>
                    {item.distanceKm} km • ~{item.etaMinutes} min
                  </Text>
                </View>
                <View style={styles.infoChip}>
                  <Text style={styles.infoChipText}>Tier {item.tier}</Text>
                </View>
              </View>

              {Boolean(item.notes) && (
                <Text style={styles.notes}>Notes: {item.notes}</Text>
              )}

              <View style={styles.statusRow}>
                <Text style={styles.statusLabel}>Status</Text>
                <Text
                  style={[
                    styles.statusValue,
                    item.responseStatus === 'accepted' && styles.acceptedText,
                    item.responseStatus === 'declined' && styles.declinedText,
                  ]}
                >
                  {item.responseStatus.toUpperCase()}
                </Text>
              </View>

              {hasMission && (
                <View style={styles.missionBox}>
                  <View style={styles.missionTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.missionTitle}>
                        {item.fulfillmentStage === 'withdrawn'
                          ? 'Mission Withdrawn'
                          : 'Active Donation Mission'}
                      </Text>
                      <Text style={styles.missionStage}>
                        {STAGE_LABELS[item.fulfillmentStage] || item.fulfillmentStage}
                      </Text>
                    </View>
                    {Boolean(item.arrivalPin) &&
                      ['accepted', 'en_route', 'arrived'].includes(item.fulfillmentStage) && (
                        <TouchableOpacity
                          style={styles.pinBox}
                          onPress={() =>
                            setRevealedPinByMatch((prev) => ({
                              ...prev,
                              [item.matchId]: !prev[item.matchId],
                            }))
                          }
                        >
                          <Text style={styles.pinLabel}>ARRIVAL PIN</Text>
                          <Text style={styles.pinValue}>
                            {revealedPinByMatch[item.matchId] ? item.arrivalPin : '••••'}
                          </Text>
                          <Text style={styles.pinHint}>
                            {revealedPinByMatch[item.matchId] ? 'Tap to hide' : 'Tap to show'}
                          </Text>
                        </TouchableOpacity>
                      )}
                  </View>

                  <Text style={styles.privacyText}>
                    {['donated', 'deferred', 'withdrawn'].includes(item.fulfillmentStage)
                      ? `Donation mission ${item.fulfillmentStage}. Slot closed.`
                      : `Contact & GPS shared with ${item.hospitalName}. Tap the Arrival PIN when at the blood bank desk.`}
                  </Text>

                  {Boolean(item.deferralReason) && (
                    <Text style={styles.deferralNote}>
                      Note: {item.deferralReason}
                    </Text>
                  )}

                  {['accepted', 'en_route'].includes(item.fulfillmentStage) && (
                    <View style={styles.journeyRow}>
                      {item.fulfillmentStage === 'accepted' && (
                        <TouchableOpacity
                          style={styles.journeyBtn}
                          disabled={actingId === item.requestId}
                          onPress={() => updateJourney(item.requestId, 'en_route')}
                        >
                          <Text style={styles.journeyBtnText}>I&apos;m On the Way</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={[styles.journeyBtn, styles.arrivedBtn]}
                        disabled={actingId === item.requestId}
                        onPress={() => updateJourney(item.requestId, 'arrived')}
                      >
                        <Text style={styles.arrivedBtnText}>I&apos;ve Arrived</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {item.responseStatus === 'accepted' &&
                    item.requestStatus !== 'cancelled' &&
                    !['donated', 'deferred', 'withdrawn'].includes(item.fulfillmentStage) && (
                      withdrawConfirmId === item.requestId ? (
                        <View style={styles.withdrawBox}>
                          <Text style={styles.withdrawBoxTitle}>
                            Cancel accepted donation midway?
                          </Text>
                          <Text style={styles.withdrawBoxSub}>
                            The hospital is notified and the slot re-opens immediately without 90/120-day cooldown penalty.
                          </Text>
                          <View style={styles.reasonChipsRow}>
                            {[
                              'Delayed / Traffic',
                              'Medical / Emergency',
                              'Unable to reach hospital',
                            ].map((preset) => (
                              <TouchableOpacity
                                key={preset}
                                style={[
                                  styles.reasonChip,
                                  withdrawReason === preset && styles.reasonChipActive,
                                ]}
                                onPress={() => setWithdrawReason(preset)}
                              >
                                <Text
                                  style={[
                                    styles.reasonChipText,
                                    withdrawReason === preset && styles.reasonChipTextActive,
                                  ]}
                                >
                                  {preset}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                          <TextInput
                            style={styles.withdrawInput}
                            value={withdrawReason}
                            onChangeText={setWithdrawReason}
                            placeholder="Reason for cancelling midway..."
                          />
                          <View style={styles.journeyRow}>
                            <TouchableOpacity
                              style={styles.keepMissionBtn}
                              disabled={actingId === item.requestId}
                              onPress={() => setWithdrawConfirmId(null)}
                            >
                              <Text style={styles.keepMissionText}>Keep Mission</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.confirmWithdrawBtn}
                              disabled={actingId === item.requestId}
                              onPress={() => performWithdraw(item)}
                            >
                              <Text style={styles.confirmWithdrawText}>
                                {actingId === item.requestId
                                  ? 'Cancelling...'
                                  : 'Confirm Cancel Midway'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={styles.withdrawBtn}
                          disabled={actingId === item.requestId}
                          onPress={() => {
                            setWithdrawConfirmId(item.requestId);
                            setWithdrawReason('Unable to reach hospital in time');
                          }}
                        >
                          <Text style={styles.withdrawBtnText}>
                            Cancel Request Midway
                          </Text>
                        </TouchableOpacity>
                      )
                    )}

                  <TouchableOpacity
                    style={[styles.openChatBtn, chatLocked && styles.openChatBtnLocked]}
                    onPress={() => onOpenChat && onOpenChat(item)}
                  >
                    <Text
                      style={[
                        styles.openChatText,
                        chatLocked && styles.openChatTextLocked,
                      ]}
                    >
                      {chatLocked
                        ? `View Chat Archive (${item.messages?.length || 0}) →`
                        : `Open Hospital Chat (${item.messages?.length || 0}) →`}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {isPendingResponse && !isClosed && (
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.btn, styles.declineBtn]}
                    disabled={actingId === item.requestId}
                    onPress={() => confirmDecision(item, 'declined')}
                  >
                    <Text style={styles.declineBtnText}>Decline</Text>
                  </TouchableOpacity>
                  {canAccept && (
                    <TouchableOpacity
                      style={[styles.btn, styles.acceptBtn]}
                      disabled={actingId === item.requestId}
                      onPress={() => confirmDecision(item, 'accepted')}
                    >
                      <Text style={styles.acceptBtnText}>
                        {actingId === item.requestId ? 'Sending...' : 'Accept Request'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 32,
  },
  sectionHeader: {
    marginBottom: 14,
  },
  heading: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
  },
  subtext: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 3,
  },
  cooldownBanner: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 14,
    padding: 13,
    marginBottom: 14,
  },
  cooldownTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400e',
    marginBottom: 4,
  },
  cooldownText: {
    fontSize: 12,
    color: '#78350f',
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 28,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#334155',
  },
  emptyText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
    shadowColor: '#0f172a',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  groupBadge: {
    backgroundColor: '#be123c',
    borderRadius: 12,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupBadgeText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '900',
  },
  headerMid: {
    flex: 1,
  },
  hospitalName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  hospitalAddr: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  urgencyPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  urgencyText: {
    fontSize: 10,
    fontWeight: '800',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  infoChip: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  infoChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  notes: {
    fontSize: 12,
    color: '#475569',
    marginTop: 10,
    backgroundColor: '#f8fafc',
    padding: 10,
    borderRadius: 10,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  statusLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  statusValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0369a1',
  },
  acceptedText: {
    color: '#059669',
  },
  declinedText: {
    color: '#e11d48',
  },
  missionBox: {
    marginTop: 12,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 14,
    padding: 14,
  },
  missionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  missionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065f46',
  },
  missionStage: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
    marginTop: 2,
  },
  pinBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
  },
  pinLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#047857',
  },
  pinValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#064e3b',
    letterSpacing: 2,
  },
  pinHint: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    marginTop: 2,
  },
  privacyText: {
    fontSize: 11,
    color: '#065f46',
    marginTop: 8,
    lineHeight: 16,
  },
  deferralNote: {
    fontSize: 11,
    color: '#b45309',
    fontWeight: '700',
    marginTop: 6,
  },
  journeyRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  journeyBtn: {
    flex: 1,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  journeyBtnText: {
    color: '#1d4ed8',
    fontSize: 12,
    fontWeight: '700',
  },
  arrivedBtn: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  arrivedBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  withdrawBtn: {
    marginTop: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  withdrawBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#b91c1c',
  },
  withdrawBox: {
    marginTop: 10,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    borderRadius: 12,
    padding: 12,
  },
  withdrawBoxTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#9a3412',
  },
  withdrawBoxSub: {
    fontSize: 11,
    color: '#7c2d12',
    marginTop: 3,
    lineHeight: 16,
  },
  reasonChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  reasonChip: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reasonChipActive: {
    backgroundColor: '#ea580c',
    borderColor: '#ea580c',
  },
  reasonChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9a3412',
  },
  reasonChipTextActive: {
    color: '#ffffff',
  },
  withdrawInput: {
    marginTop: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fdba74',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: '#0f172a',
  },
  keepMissionBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  keepMissionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  confirmWithdrawBtn: {
    flex: 1.4,
    backgroundColor: '#dc2626',
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  confirmWithdrawText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
  },
  openChatBtn: {
    marginTop: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  openChatBtnLocked: {
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  openChatText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#065f46',
  },
  openChatTextLocked: {
    color: '#475569',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  declineBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  declineBtnText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 13,
  },
  acceptBtn: {
    backgroundColor: '#059669',
  },
  acceptBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
});
