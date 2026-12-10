import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  Unlock,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

const QUICK_REPLIES = [
  'Please report to the Blood Bank Desk on Ground Floor.',
  'Bring a valid government photo ID for verification.',
  'Our coordinator is ready at Emergency Gate 2.',
];

export default function MessagesPage({
  requests = [],
  initialSelection = null,
  socket,
}) {
  const [conversations, setConversations] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedKey, setSelectedKey] = useState(
    initialSelection ? `${initialSelection.requestId}:${initialSelection.matchId}` : null
  );
  const [messages, setMessages] = useState([]);
  const [chatLocked, setChatLocked] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    try {
      const reqList = requests.length > 0 ? requests : (await apiRequest('/api/requests')).requests || [];
      const acceptedPairs = [];

      await Promise.all(
        reqList.map(async (r) => {
          try {
            const data = await apiRequest(`/api/requests/${r._id}/matches`);
            (data.eligibleMatches || [])
              .filter((m) => ['accepted', 'withdrawn'].includes(m.responseStatus))
              .forEach((m) => {
                acceptedPairs.push({
                  key: `${r._id}:${m._id}`,
                  requestId: r._id,
                  matchId: m._id,
                  bloodGroup: r.bloodGroup,
                  urgency: r.urgency,
                  requestStatus: r.status,
                  match: m,
                });
              });
          } catch {
            // Skip inaccessible request
          }
        })
      );

      setConversations(acceptedPairs);
      if (acceptedPairs.length > 0) {
        setSelectedKey((prev) => {
          if (prev && acceptedPairs.some((c) => c.key === prev)) return prev;
          return acceptedPairs[0].key;
        });
      }
    } finally {
      setLoadingList(false);
    }
  }, [requests]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (initialSelection?.requestId && initialSelection?.matchId) {
      setSelectedKey(`${initialSelection.requestId}:${initialSelection.matchId}`);
    }
  }, [initialSelection?.requestId, initialSelection?.matchId]);

  const activeConv = conversations.find((c) => c.key === selectedKey) || null;

  const loadMessages = useCallback(async (conv) => {
    if (!conv) return;
    setLoadingChat(true);
    setError('');
    try {
      const res = await apiRequest(
        `/api/requests/${conv.requestId}/matches/${conv.matchId}/chat`
      );
      setMessages(res.messages || []);
      setChatLocked(Boolean(res.chatLocked));
      setLockReason(res.lockReason || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingChat(false);
    }
  }, []);

  useEffect(() => {
    if (activeConv) {
      loadMessages(activeConv);
    }
  }, [activeConv?.key, loadMessages]);

  useEffect(() => {
    if (!socket) return;
    const onMsg = (payload) => {
      if (activeConv && String(payload.matchId) === String(activeConv.matchId)) {
        setMessages((prev) => {
          const exists = prev.some((m) => String(m._id) === String(payload.message._id));
          return exists ? prev : [...prev, payload.message];
        });
      }
      loadConversations();
    };
    const onClosed = (payload) => {
      if (activeConv && String(payload.matchId) === String(activeConv.matchId)) {
        setChatLocked(true);
        setLockReason(
          payload.lockReason ||
            'Donation completed. Chat disabled and transcript preserved for analysis.'
        );
      }
      loadConversations();
    };
    socket.on('match:chat_message', onMsg);
    socket.on('match:chat_closed', onClosed);
    return () => {
      socket.off('match:chat_message', onMsg);
      socket.off('match:chat_closed', onClosed);
    };
  }, [socket, activeConv?.matchId, loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (rawText) => {
    if (!activeConv || chatLocked) return;
    const clean = String(rawText || '').trim();
    if (!clean) return;
    setSending(true);
    setError('');
    try {
      const res = await apiRequest(
        `/api/requests/${activeConv.requestId}/matches/${activeConv.matchId}/chat`,
        {
          method: 'POST',
          body: { text: clean },
        }
      );
      setMessages(res.messages || []);
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden grid md:grid-cols-12 min-h-[600px]">
      {/* Left Conversations List */}
      <div className="md:col-span-4 border-r border-slate-200 flex flex-col">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Donor Conversations ({conversations.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={loadConversations}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
            title="Refresh conversations"
          >
            <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loadingList && conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Loading accepted donor chats...
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Chat unlocks automatically once a donor accepts an emergency blood request.
            </div>
          ) : (
            conversations.map((c) => {
              const isSelected = c.key === selectedKey;
              const isLocked = ['donated', 'deferred', 'withdrawn'].includes(c.match.fulfillmentStage);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedKey(c.key)}
                  className={`w-full text-left p-4 transition cursor-pointer ${
                    isSelected
                      ? 'bg-rose-50/80 border-l-4 border-l-rose-600'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900 truncate">
                      {c.match.donorDetails?.name}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[11px]">
                      {c.bloodGroup}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="capitalize inline-flex items-center gap-1">
                      {isLocked ? (
                        <Lock className="w-3 h-3 text-slate-400" />
                      ) : (
                        <Unlock className="w-3 h-3 text-emerald-600" />
                      )}
                      {c.match.fulfillmentStage?.replace('_', ' ')}
                    </span>
                    <span>{c.match.messagesCount || 0} msg(s)</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Chat Workspace */}
      <div className="md:col-span-8 flex flex-col bg-slate-50/60">
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-500">
            <MessageSquare className="w-10 h-10 text-slate-300 mb-3" />
            <p className="text-sm font-semibold text-slate-700">No Conversation Selected</p>
            <p className="text-xs mt-1 max-w-sm">
              Select an accepted donor conversation from the left panel to coordinate arrival or review an archived donation transcript.
            </p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="bg-white px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {activeConv.match.donorDetails?.name}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800">
                    {activeConv.bloodGroup}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      chatLocked
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {chatLocked ? 'Archived' : 'Live'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    {activeConv.match.donorDetails?.phone}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Mail className="w-3 h-3" />
                    {activeConv.match.donorDetails?.email}
                  </span>
                </div>
              </div>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[420px]">
              {loadingChat ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Loading messages...
                </p>
              ) : messages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  {chatLocked
                    ? 'No chat messages were recorded during this donation.'
                    : 'No messages yet. Send arrival instructions below.'}
                </p>
              ) : (
                messages.map((m, idx) => {
                  const isHospital = m.senderRole === 'hospital';
                  return (
                    <div
                      key={m._id || idx}
                      className={`flex flex-col ${isHospital ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-xs shadow-2xs ${
                          isHospital
                            ? 'bg-rose-600 text-white rounded-br-xs'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
                        }`}
                      >
                        <p className="font-semibold text-[10px] opacity-80 mb-0.5">
                          {m.senderName} •{' '}
                          {m.sentAt ? new Date(m.sentAt).toLocaleTimeString() : ''}
                        </p>
                        <p className="leading-relaxed">{m.text}</p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {error && (
              <div className="px-5 py-2 bg-rose-50 border-t border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}

            {/* Footer: Locked Archive Notice or Composer */}
            {chatLocked ? (
              <div className="p-4 bg-slate-100 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-700">
                <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  {lockReason ||
                    'Donation completed. Chat connection is disabled and transcript is preserved for later analysis.'}
                </span>
              </div>
            ) : (
              <div className="bg-white border-t border-slate-200">
                <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5">
                  {QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => sendMessage(qr)}
                      className="text-[11px] px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      {qr}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendMessage(text);
                  }}
                  className="p-3.5 flex items-center gap-2"
                >
                  <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type arrival instructions for donor..."
                    className="flex-1 px-3.5 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="submit"
                    disabled={sending || !text.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
