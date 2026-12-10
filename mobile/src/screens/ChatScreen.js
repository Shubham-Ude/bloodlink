import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest } from '../services/api';

const QUICK_CHATS = [
  "I'm 10 mins away.",
  'Which gate / blood bank wing should I report to?',
  'Delayed by traffic (+10 mins).',
];

export default function ChatScreen({ item, socket, onBack, onMessagesUpdated }) {
  const [messages, setMessages] = useState(item?.messages || []);
  const [chatLocked, setChatLocked] = useState(
    ['donated', 'deferred'].includes(item?.fulfillmentStage) ||
      item?.requestStatus === 'cancelled'
  );
  const [lockReason, setLockReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showWithdrawBar, setShowWithdrawBar] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('Unable to reach hospital in time');
  const [withdrawing, setWithdrawing] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (!item) return;
    setLoading(true);
    apiRequest(`/api/requests/${item.requestId}/matches/${item.matchId}/chat`)
      .then((res) => {
        setMessages(res.messages || []);
        setChatLocked(Boolean(res.chatLocked));
        setLockReason(res.lockReason || '');
      })
      .catch((err) => {
        if (Platform.OS === 'web') {
          window.alert(err.message);
        } else {
          Alert.alert('Chat Error', err.message);
        }
      })
      .finally(() => setLoading(false));
  }, [item?.requestId, item?.matchId]);

  useEffect(() => {
    if (!socket || !item) return;
    const onMsg = (payload) => {
      if (String(payload.matchId) === String(item.matchId)) {
        setMessages((prev) => {
          const exists = prev.some((m) => String(m._id) === String(payload.message._id));
          return exists ? prev : [...prev, payload.message];
        });
      }
    };
    const onClosed = (payload) => {
      if (String(payload.matchId) === String(item.matchId)) {
        setChatLocked(true);
        setLockReason(
          payload.lockReason ||
            'Chat closed after donation completion. Transcript is preserved for analysis.'
        );
      }
    };
    socket.on('match:chat_message', onMsg);
    socket.on('match:chat_closed', onClosed);
    return () => {
      socket.off('match:chat_message', onMsg);
      socket.off('match:chat_closed', onClosed);
    };
  }, [socket, item?.matchId]);

  useEffect(() => {
    if (scrollRef.current) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [messages.length]);

  const sendMessage = async (rawText) => {
    if (chatLocked) return;
    const clean = String(rawText || '').trim();
    if (!clean) return;
    setSending(true);
    try {
      const res = await apiRequest(
        `/api/requests/${item.requestId}/matches/${item.matchId}/chat`,
        {
          method: 'POST',
          body: { text: clean },
        }
      );
      setMessages(res.messages || []);
      setText('');
      if (onMessagesUpdated) onMessagesUpdated();
    } catch (err) {
      if (Platform.OS === 'web') {
        window.alert(err.message);
      } else {
        Alert.alert('Unable to Send', err.message);
      }
    } finally {
      setSending(false);
    }
  };

  const canWithdrawMidway =
    !chatLocked &&
    item?.responseStatus === 'accepted' &&
    item?.requestStatus !== 'cancelled' &&
    !['donated', 'deferred', 'withdrawn'].includes(item?.fulfillmentStage);

  const handleWithdrawMidway = async () => {
    setWithdrawing(true);
    try {
      await apiRequest(`/api/requests/${item.requestId}/withdraw`, {
        method: 'POST',
        body: { reason: withdrawReason.trim() || 'Cancelled midway from chat' },
      });
      setShowWithdrawBar(false);
      setChatLocked(true);
      setLockReason('You withdrew from this request midway. Transcript preserved.');
      if (onMessagesUpdated) await onMessagesUpdated();
    } catch (err) {
      if (Platform.OS === 'web') {
        window.alert(err.message);
      } else {
        Alert.alert('Cancel Failed', err.message);
      }
    } finally {
      setWithdrawing(false);
    }
  };

  if (!item) return null;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Dedicated Chat Top Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {item.hospitalName}
          </Text>
          <Text style={styles.headerSub}>
            {item.bloodGroup} • {chatLocked ? 'Archived Transcript' : 'Live Coordination Chat'}
          </Text>
        </View>
        {canWithdrawMidway && (
          <TouchableOpacity
            style={styles.cancelMidwayHeaderBtn}
            onPress={() => setShowWithdrawBar((v) => !v)}
          >
            <Text style={styles.cancelMidwayHeaderText}>Cancel Midway</Text>
          </TouchableOpacity>
        )}
        <View
          style={[
            styles.statusPill,
            chatLocked ? styles.statusLocked : styles.statusLive,
          ]}
        >
          <Text
            style={[
              styles.statusPillText,
              chatLocked ? styles.statusLockedText : styles.statusLiveText,
            ]}
          >
            {chatLocked ? 'ARCHIVED' : 'ACTIVE'}
          </Text>
        </View>
      </View>

      {showWithdrawBar && canWithdrawMidway && (
        <View style={styles.withdrawBar}>
          <Text style={styles.withdrawBarTitle}>
            Cancel this accepted request midway?
          </Text>
          <View style={styles.withdrawBarRow}>
            <TextInput
              style={styles.withdrawBarInput}
              value={withdrawReason}
              onChangeText={setWithdrawReason}
              placeholder="Reason..."
            />
            <TouchableOpacity
              style={styles.withdrawBarConfirm}
              disabled={withdrawing}
              onPress={handleWithdrawMidway}
            >
              <Text style={styles.withdrawBarConfirmText}>
                {withdrawing ? '...' : 'Confirm Cancel'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.withdrawBarKeep}
              onPress={() => setShowWithdrawBar(false)}
            >
              <Text style={styles.withdrawBarKeepText}>Keep</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Messages List */}
      <ScrollView
        ref={scrollRef}
        style={styles.messagesScroll}
        contentContainerStyle={styles.messagesContent}
      >
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color="#be123c" />
            <Text style={styles.emptyText}>Loading conversation...</Text>
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.centerBox}>
            <Text style={styles.emptyTitle}>
              {chatLocked ? 'No Chat Transcript' : 'Direct Coordination Ready'}
            </Text>
            <Text style={styles.emptyText}>
              {chatLocked
                ? 'No messages were exchanged during this donation.'
                : 'Coordinate your arrival gate, wing, or ETA directly with hospital staff.'}
            </Text>
          </View>
        ) : (
          messages.map((m, idx) => {
            const isDonor = m.senderRole === 'donor';
            return (
              <View
                key={m._id || idx}
                style={[
                  styles.bubbleRow,
                  isDonor ? styles.bubbleRowRight : styles.bubbleRowLeft,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    isDonor ? styles.bubbleDonor : styles.bubbleHospital,
                  ]}
                >
                  <Text
                    style={[
                      styles.senderLabel,
                      isDonor ? styles.senderLabelDonor : styles.senderLabelHospital,
                    ]}
                  >
                    {m.senderName}
                  </Text>
                  <Text
                    style={[
                      styles.messageText,
                      isDonor ? styles.messageTextDonor : styles.messageTextHospital,
                    ]}
                  >
                    {m.text}
                  </Text>
                  {Boolean(m.sentAt) && (
                    <Text
                      style={[
                        styles.timeText,
                        isDonor ? styles.timeTextDonor : styles.timeTextHospital,
                      ]}
                    >
                      {new Date(m.sentAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Bottom Composer or Read-Only Archive Banner */}
      {chatLocked ? (
        <View style={styles.lockedFooter}>
          <Text style={styles.lockedTitle}>Chat Closed</Text>
          <Text style={styles.lockedDesc}>
            {lockReason ||
              'Donation completed. Messaging is disabled and this transcript is preserved for analysis.'}
          </Text>
        </View>
      ) : (
        <View style={styles.composerWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickScroll}
          >
            {QUICK_CHATS.map((qc) => (
              <TouchableOpacity
                key={qc}
                style={styles.quickChip}
                disabled={sending}
                onPress={() => sendMessage(qc)}
              >
                <Text style={styles.quickChipText}>{qc}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="Write a message to hospital..."
              returnKeyType="send"
              onSubmitEditing={() => sendMessage(text)}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.55 }]}
              disabled={!text.trim() || sending}
              onPress={() => sendMessage(text)}
            >
              <Text style={styles.sendBtnText}>{sending ? '...' : 'Send'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  backText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  headerSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusLive: {
    backgroundColor: '#dcfce7',
  },
  statusLocked: {
    backgroundColor: '#e2e8f0',
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  statusLiveText: {
    color: '#166534',
  },
  statusLockedText: {
    color: '#475569',
  },
  cancelMidwayHeaderBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  cancelMidwayHeaderText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#b91c1c',
  },
  withdrawBar: {
    backgroundColor: '#fff7ed',
    borderBottomWidth: 1,
    borderBottomColor: '#fed7aa',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  withdrawBarTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#9a3412',
  },
  withdrawBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  withdrawBarInput: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fdba74',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 11,
    color: '#0f172a',
  },
  withdrawBarConfirm: {
    backgroundColor: '#dc2626',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  withdrawBarConfirmText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  withdrawBarKeep: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  withdrawBarKeepText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  messagesScroll: {
    flex: 1,
  },
  messagesContent: {
    padding: 16,
    paddingBottom: 24,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
  },
  bubbleRow: {
    marginBottom: 10,
    flexDirection: 'row',
  },
  bubbleRowRight: {
    justifyContent: 'flex-end',
  },
  bubbleRowLeft: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  bubbleDonor: {
    backgroundColor: '#be123c',
    borderBottomRightRadius: 4,
  },
  bubbleHospital: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderBottomLeftRadius: 4,
  },
  senderLabel: {
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 3,
  },
  senderLabelDonor: {
    color: '#ffe4e6',
  },
  senderLabelHospital: {
    color: '#64748b',
  },
  messageText: {
    fontSize: 13,
    lineHeight: 18,
  },
  messageTextDonor: {
    color: '#ffffff',
  },
  messageTextHospital: {
    color: '#0f172a',
  },
  timeText: {
    fontSize: 9,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  timeTextDonor: {
    color: '#fecdd3',
  },
  timeTextHospital: {
    color: '#94a3b8',
  },
  composerWrap: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 8,
    paddingBottom: 10,
  },
  quickScroll: {
    paddingHorizontal: 12,
    gap: 8,
    paddingBottom: 8,
  },
  quickChip: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  quickChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  inputRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  sendBtn: {
    backgroundColor: '#be123c',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  sendBtnText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
  },
  lockedFooter: {
    backgroundColor: '#e2e8f0',
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
    padding: 14,
  },
  lockedTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#334155',
  },
  lockedDesc: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
});
