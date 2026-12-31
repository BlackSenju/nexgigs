"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Search, Send, ArrowLeft, User, Loader2, Sparkles } from "lucide-react";
import { SafetyActions } from "@/components/safety/safety-actions";
import { ReportDialog } from "@/components/safety/report-dialog";
import { ContentChecker } from "@/components/ui/ai-assist";
import { Notice } from "@/components/ui/notice";
import { FounderBadge } from "@/components/ui/founder-badge";
import { Button } from "@/components/ui/button";
import { planHasAi } from "@/lib/ai-limits";
import { createClient } from "@/lib/supabase/client";
import {
  findConversationWith,
  getConversations,
  getMessages,
  openOrderConversation,
  sendMessage,
  startConversation,
} from "@/lib/actions/messages";
import { billingOptions, planMessage } from "@/lib/plan-prices";
import { readMessagesLink, withMessage, type MessagesLink } from "@/lib/messages-thread";

interface Conversation {
  id: string;
  otherUser: { id: string; first_name: string; last_initial: string } | null;
  jobTitle: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unread: number | null;
}

interface Message {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

interface LinkTarget {
  id?: string;
  draft?: string;
  /** A whole message to start from, which can be sent as it is. */
  opening?: string;
  /** A member you have no conversation with yet: one is made only when you choose to start it. */
  recipient?: { id: string; name: string };
  error?: string;
}

/** The message for a plan the customer picked weekly or monthly billing on, from the listing itself. */
async function planOpening({ to, plan, billing }: MessagesLink): Promise<string | undefined> {
  if (!to || !plan || !billing) return undefined;
  const { data: item } = await createClient().from("nexgigs_shop_items")
    .select("title, price, price_weekly, recurring_interval, price_basic, price_standard, price_premium")
    .eq("id", plan).eq("seller_id", to).eq("is_active", true).maybeSingle();
  const choice = item && billingOptions(item).find((o) => o.interval === billing);
  return choice ? planMessage(item.title, choice) : undefined;
}

/** Finds the conversation a link asks for, and any first line for it. */
async function openFromLink(params: MessagesLink): Promise<LinkTarget> {
  try {
    if (params.order) {
      // Only the buyer and seller of a paid order can open this one.
      const result = await openOrderConversation(params.order);
      return { id: result.conversationId, draft: result.draft, error: result.error };
    }
    if (params.to) {
      const result = await findConversationWith(params.to);
      if (result.error) return { error: result.error };
      const opening = await planOpening(params);
      if (result.conversationId) return { id: result.conversationId, opening };
      return { recipient: { id: params.to, name: result.otherName ?? "this member" }, opening };
    }
    if (params.conversation) return { id: params.conversation };
    return {};
  } catch {
    return { error: "We couldn't open that conversation. Refresh the page to try again." };
  }
}

const REPLY_IDEAS_FAILED = "Reply ideas aren't available right now. Try again later.";

export default function MessagesPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConvo, setSelectedConvo] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [userId, setUserId] = useState("");
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [suggestingReply, setSuggestingReply] = useState(false);
  const [canSuggest, setCanSuggest] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<LinkTarget["recipient"] | null>(null);
  const [starting, setStarting] = useState(false);
  // One report form for the whole chat, opened for whichever message.
  const [reportingMessageId, setReportingMessageId] = useState<string | null>(null);
  // The first line an order link fills in; sending only that says nothing.
  const [draft, setDraft] = useState("");
  // Kept until the conversation it belongs to is started.
  const [opening, setOpening] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const suggestionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load conversations and check subscription tier
  useEffect(() => {
    async function load() {
      // Open the linked conversation first, so a new one is in the list.
      // The link comes from the address: this page is prerendered, so a
      // searchParams prop would be frozen to {} on deploy.
      const linked = await openFromLink(readMessagesLink(window.location.search));
      let result: Awaited<ReturnType<typeof getConversations>> = { conversations: [] };
      try {
        result = await getConversations();
      } catch {
        setNotice("We couldn't load your messages. Refresh the page to try again.");
      }
      setConversations(result.conversations);
      setUserId(result.userId ?? "");
      if (linked.error) setNotice(linked.error);
      if (linked.recipient) {
        setRecipient(linked.recipient);
        setOpening(linked.opening ?? "");
      }
      if (linked.id) {
        if (result.conversations.some((c) => c.id === linked.id)) {
          setSelectedConvo(linked.id);
          if (linked.draft) { setNewMessage(linked.draft); setDraft(linked.draft); }
          else if (linked.opening) setNewMessage(linked.opening);
        } else if (!linked.error) {
          setNotice("That conversation isn't in your messages.");
        }
      }
      setLoading(false);

      // Reply suggestions come with some plans
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: subs } = await supabase
          .from("nexgigs_subscriptions")
          .select("tier, status")
          .eq("user_id", user.id)
          .eq("status", "active")
          .order("created_at", { ascending: false })
          .limit(1);
        setCanSuggest(planHasAi(subs?.[0]?.tier, "reply"));
      }
    }
    load();
    // Links are read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load messages for selected conversation
  useEffect(() => {
    if (!selectedConvo) return;

    async function loadMessages() {
      const result = await getMessages(selectedConvo!);
      setMessages(result.messages as Message[]);
      setUserId(result.userId);
    }
    loadMessages();
  }, [selectedConvo]);

  // Supabase Realtime subscription for new messages
  useEffect(() => {
    if (!selectedConvo) return;

    const supabase = createClient();
    const channel = supabase
      .channel(`messages:${selectedConvo}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "nexgigs_messages",
          filter: `conversation_id=eq.${selectedConvo}`,
        },
        (payload) => {
          setMessages((prev) => withMessage(prev, payload.new as Message));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedConvo]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const activeConvo = conversations.find((c) => c.id === selectedConvo);

  // Clear suggestions when conversation changes
  useEffect(() => {
    setAiSuggestions([]);
    if (suggestionsTimerRef.current) {
      clearTimeout(suggestionsTimerRef.current);
      suggestionsTimerRef.current = null;
    }
  }, [selectedConvo]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (suggestionsTimerRef.current) {
        clearTimeout(suggestionsTimerRef.current);
      }
    };
  }, []);

  const handleAiSuggest = useCallback(async () => {
    if (suggestingReply || messages.length === 0) return;
    setSuggestingReply(true);
    setNotice(null);
    setAiSuggestions([]);

    // Build conversation context from last 5 messages
    const recentMessages = messages.slice(-5).map((msg) => {
      const isMe = msg.sender_id === userId;
      return `${isMe ? "Me" : "Them"}: ${msg.content}`;
    });

    try {
      const res = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "reply",
          conversationContext: recentMessages.join("\n"),
          userRole: "gigger",
          jobTitle: activeConvo?.jobTitle || undefined,
        }),
      });
      const data = await res.json();
      if (data.suggestions && Array.isArray(data.suggestions)) {
        setAiSuggestions(data.suggestions);
        // Auto-dismiss after 30 seconds
        suggestionsTimerRef.current = setTimeout(() => {
          setAiSuggestions([]);
          suggestionsTimerRef.current = null;
        }, 30000);
      } else {
        setNotice(typeof data.error === "string" ? data.error : REPLY_IDEAS_FAILED);
      }
    } catch {
      setNotice(REPLY_IDEAS_FAILED);
    } finally {
      setSuggestingReply(false);
    }
  }, [suggestingReply, messages, userId, activeConvo]);

  function handleSelectSuggestion(suggestion: string) {
    setNewMessage(suggestion);
    setAiSuggestions([]);
    if (suggestionsTimerRef.current) {
      clearTimeout(suggestionsTimerRef.current);
      suggestionsTimerRef.current = null;
    }
  }

  async function handleStart() {
    if (!recipient || starting) return;
    setStarting(true);
    setNotice(null);
    try {
      const started = await startConversation(recipient.id);
      if (started.error || !started.conversationId) {
        setNotice(started.error ?? "We couldn't start that conversation. Try again.");
        return;
      }
      const result = await getConversations();
      setConversations(result.conversations);
      setRecipient(null);
      setSelectedConvo(started.conversationId);
      if (opening) { setNewMessage(opening); setOpening(""); }
    } catch {
      setNotice("We couldn't start that conversation. Try again.");
    } finally {
      setStarting(false);
    }
  }

  const onlyDraft = draft !== "" && newMessage.trim() === draft.trim();

  async function handleSend() {
    if (!newMessage.trim() || onlyDraft || !selectedConvo || sendingMsg) return;
    setSendingMsg(true);

    const result = await sendMessage(selectedConvo, newMessage);
    if (result.error) {
      setNotice(result.error);
    } else {
      // Shown straight away; Realtime may send the same row again, or not at all.
      if (result.message) setMessages((prev) => withMessage(prev, result.message as Message));
      setNewMessage("");
      setDraft("");
      setNotice(null);
    }
    setSendingMsg(false);
  }

  function formatTime(date: string) {
    const d = new Date(date);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return "now";
    if (diffMins < 60) return `${diffMins}m`;
    if (diffHours < 24) return `${diffHours}h`;
    if (diffDays < 7) return `${diffDays}d`;
    return d.toLocaleDateString();
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
      </div>
    );
  }

  // Conversation list
  if (!selectedConvo) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-4">
        <h1 className="text-xl font-bold text-foreground mb-4">Messages</h1>
        {notice && <Notice tone="danger" className="mb-4">{notice}</Notice>}
        {recipient && (
          <Notice
            tone="info"
            className="mb-4"
            title={`Message ${recipient.name}`}
            action={<Button size="sm" loading={starting} onClick={handleStart}>Start conversation</Button>}
          >
            You don&apos;t have a conversation with {recipient.name} yet.
          </Notice>
        )}

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search messages..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-card border border-line text-foreground text-sm placeholder:text-zinc-500 focus:outline-none focus:border-brand-orange/50"
          />
        </div>

        {conversations.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-zinc-500">No messages yet.</p>
            <p className="text-xs text-zinc-600 mt-1">
              Start a conversation from a job listing or profile page.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {conversations.map((convo) => (
              <button
                key={convo.id}
                onClick={() => setSelectedConvo(convo.id)}
                className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-card transition-colors text-left"
              >
                <div className="w-11 h-11 rounded-full bg-zinc-700 flex items-center justify-center flex-shrink-0">
                  <User className="w-5 h-5 text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
                      <span className="truncate">
                        {convo.otherUser
                          ? `${convo.otherUser.first_name} ${convo.otherUser.last_initial}.`
                          : "Unknown"}
                      </span>
                      <FounderBadge userId={convo.otherUser?.id} />
                    </span>
                    <span className="shrink-0 pl-2 text-xs text-zinc-500">
                      {convo.lastMessageAt ? formatTime(convo.lastMessageAt) : ""}
                    </span>
                  </div>
                  {convo.jobTitle && (
                    <p className="text-xs text-zinc-500 truncate">
                      {convo.jobTitle}
                    </p>
                  )}
                  <p className="text-sm text-zinc-400 truncate">
                    {convo.lastMessage ?? "No messages yet"}
                  </p>
                </div>
                {Number(convo.unread) > 0 && (
                  <div className="w-5 h-5 rounded-full bg-brand-orange text-accent-fg text-xs flex items-center justify-center flex-shrink-0">
                    {convo.unread}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Message thread
  return (
    <div className="max-w-2xl mx-auto flex flex-col h-[calc(100vh-8rem)]">
      {/* Thread header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-line">
        <button
          onClick={() => setSelectedConvo(null)}
          className="shrink-0 text-zinc-400 hover:text-foreground transition-colors"
          aria-label="Back to conversations"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="w-9 h-9 shrink-0 rounded-full bg-zinc-700 flex items-center justify-center">
          <User className="w-4 h-4 text-zinc-400" />
        </div>
        {/* min-w-0 lets a long name or gig title shorten with "…" on phones instead of wrapping. */}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
            <span className="truncate">
              {activeConvo?.otherUser
                ? `${activeConvo.otherUser.first_name} ${activeConvo.otherUser.last_initial}.`
                : "Unknown"}
            </span>
            <FounderBadge userId={activeConvo?.otherUser?.id} className="shrink-0" />
          </div>
          {activeConvo?.jobTitle && (
            <div className="text-xs text-zinc-500 truncate">{activeConvo.jobTitle}</div>
          )}
        </div>
        {activeConvo?.otherUser && (
          <SafetyActions
            key={activeConvo.otherUser.id}
            target={{ type: "member", id: activeConvo.otherUser.id }}
            member={{ id: activeConvo.otherUser.id, name: `${activeConvo.otherUser.first_name} ${activeConvo.otherUser.last_initial}.` }}
            compact
            className="ml-auto shrink-0"
          />
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <p className="text-center text-sm text-zinc-600 py-8">
            No messages yet. Say hello!
          </p>
        )}
        {messages.map((msg) => {
          const isMe = msg.sender_id === userId;
          return (
            <div
              key={msg.id}
              className={cn("max-w-[80%]", isMe ? "ml-auto" : "mr-auto")}
            >
              <div
                className={cn(
                  "px-3 py-2 rounded-card text-sm",
                  isMe
                    ? "bg-brand-orange text-accent-fg rounded-br-md"
                    : "bg-card text-zinc-200 border border-line rounded-bl-md"
                )}
              >
                {msg.content}
              </div>
              <span
                className={cn(
                  "text-xs text-zinc-600 mt-0.5 flex items-center gap-2",
                  isMe ? "justify-end" : ""
                )}
              >
                {new Date(msg.created_at).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
                {!isMe && (
                  <button
                    type="button"
                    onClick={() => setReportingMessageId(msg.id)}
                    className="rounded text-zinc-600 underline-offset-2 hover:text-zinc-300 hover:underline"
                  >
                    Report
                  </button>
                )}
              </span>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Message input */}
      <div className="px-4 py-3 border-t border-line">
        {notice && <Notice tone="danger" className="mb-2">{notice}</Notice>}
        <ContentChecker content={newMessage} className="mb-1" />

        {/* AI Suggestion pills */}
        {aiSuggestions.length > 0 && (
          <div className="flex flex-col gap-1.5 mb-2">
            <span className="text-xs text-zinc-500 font-medium flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> AI Suggestions — tap to use
            </span>
            {aiSuggestions.map((suggestion, i) => (
              <button
                key={i}
                onClick={() => handleSelectSuggestion(suggestion)}
                className="text-left text-xs px-3 py-2 rounded-lg bg-zinc-800/60 border border-line-strong/50 text-zinc-300 hover:bg-zinc-700/60 hover:border-brand-orange/30 transition-colors line-clamp-2"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          {canSuggest && (
            <button
              onClick={handleAiSuggest}
              disabled={suggestingReply || messages.length === 0}
              title="AI Suggest Reply"
              className="w-10 h-10 rounded-xl bg-zinc-800 border border-line-strong flex items-center justify-center text-zinc-400 hover:text-accent-ink-hover hover:border-brand-orange/50 transition-colors disabled:opacity-50"
            >
              {suggestingReply ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </button>
          )}
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
            placeholder="Type a message..."
            className="flex-1 px-4 py-2.5 rounded-xl bg-card border border-line text-foreground text-sm placeholder:text-zinc-500 focus:outline-none focus:border-brand-orange/50"
          />
          <button
            onClick={handleSend}
            disabled={sendingMsg || !newMessage.trim() || onlyDraft}
            className="w-10 h-10 rounded-xl bg-brand-orange flex items-center justify-center text-accent-fg hover:bg-orange-600 transition-colors disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      <ReportDialog
        open={reportingMessageId !== null}
        targetType="message"
        targetId={reportingMessageId ?? ""}
        onClose={() => setReportingMessageId(null)}
      />
    </div>
  );
}
