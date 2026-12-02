"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Send, Paperclip, Reply, Pencil, Trash2, Pin, Forward, Search,
  Smile, X, Megaphone, FileText, Download,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { REACTION_EMOJIS } from "@/lib/emojis";
import { formatRelativeTime } from "@/lib/utils";
import type { Message, MessageReaction } from "@/lib/supabase/types";
import toast from "react-hot-toast";

/**
 * The chat of a group.
 *
 * It is the same conversation machinery the private chats use — the same
 * `messages` table, the same reactions, the same pins — so a reply, a
 * reaction, an edit, a delete, a pin, a forward and a search all behave the
 * way they behave in a one-to-one chat.
 */

type Sender = {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  gender?: string | null;
};

type ChatMessage = Message & { sender?: Sender | null };

interface GroupChatProps {
  conversationId: string;
  currentUserId: string;
  /** What the reader may do, straight from the database. */
  permissions: string[];
}

const MESSAGE_LIMIT = 150;

export function GroupChat({
  conversationId,
  currentUserId,
  permissions,
}: GroupChatProps) {
  const supabase = createClient();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<Record<string, MessageReaction[]>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [editText, setEditText] = useState("");
  const [reactingTo, setReactingTo] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [peersTyping, setPeersTyping] = useState<string[]>([]);

  const fileRef = useRef<HTMLInputElement>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const canPost = permissions.includes("post");
  const canPin = permissions.includes("pin") || permissions.includes("announce");
  const canAnnounce = permissions.includes("announce");

  /* ---------------------------------------------------------------------
     Loading
     --------------------------------------------------------------------- */

  const signAttachments = useCallback(
    async (rows: Message[]) => {
      const paths = Array.from(
        new Set(rows.filter((r) => r.attachment_url).map((r) => r.attachment_url as string))
      );
      const todo = paths.filter((p) => !p.startsWith("http") && !p.startsWith("/"));
      if (todo.length === 0) return;

      const { data } = await supabase.storage.from("chat-files").createSignedUrls(todo, 6 * 60 * 60);
      const next: Record<string, string> = {};
      (data || []).forEach((entry) => {
        if (entry?.path && entry?.signedUrl) next[entry.path] = entry.signedUrl;
      });
      if (Object.keys(next).length > 0) setUrls((prev) => ({ ...prev, ...next }));
    },
    [supabase]
  );

  const loadMessages = useCallback(async () => {
    const { data } = await supabase
      .from("messages")
      .select("*, sender:profiles(id, display_name, username, avatar_url, gender)")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(MESSAGE_LIMIT);

    const rows = (data || []) as unknown as ChatMessage[];
    setMessages(rows);
    setLoading(false);
    void signAttachments(rows);

    const ids = rows.map((m) => m.id);
    if (ids.length > 0) {
      const { data: rx } = await supabase
        .from("message_reactions")
        .select("*")
        .in("message_id", ids);

      const grouped: Record<string, MessageReaction[]> = {};
      (rx || []).forEach((r) => {
        grouped[r.message_id] = [...(grouped[r.message_id] || []), r];
      });
      setReactions(grouped);
    }
  }, [conversationId, supabase, signAttachments]);

  useEffect(() => {
    setLoading(true);
    void loadMessages();
  }, [loadMessages]);

  /* ---------------------------------------------------------------------
     Live updates
     --------------------------------------------------------------------- */

  useEffect(() => {
    const channel = supabase
      .channel(`rt:group-chat:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) =>
            prev.some((m) => m.id === row.id) ? prev : [...prev, { ...row, sender: null }]
          );
          void signAttachments([row]);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...row } : m)));
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as MessageReaction;
          setReactions((prev) => ({
            ...prev,
            [row.message_id]: [
              ...(prev[row.message_id] || []).filter((r) => r.user_id !== row.user_id),
              row,
            ],
          }));
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const old = payload.old as MessageReaction;
          if (!old?.id) return;
          setReactions((prev) => {
            const next: Record<string, MessageReaction[]> = {};
            for (const mid of Object.keys(prev)) {
              next[mid] = prev[mid].filter((r) => r.id !== old.id);
            }
            return next;
          });
        }
      )
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const who = (payload as { user?: string }).user;
        if (!who || who === currentUserId) return;
        setPeersTyping((prev) => (prev.includes(who) ? prev : [...prev, who]));
        window.setTimeout(() => {
          setPeersTyping((prev) => prev.filter((u) => u !== who));
        }, 3000);
      })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [conversationId, currentUserId, supabase, signAttachments]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  /* ---------------------------------------------------------------------
     The list on the screen
     --------------------------------------------------------------------- */

  const byId = useMemo(() => {
    const map: Record<string, ChatMessage> = {};
    messages.forEach((m) => { map[m.id] = m; });
    return map;
  }, [messages]);

  const announcements = useMemo(
    () => messages.filter((m) => m.is_announcement && !m.deleted_at),
    [messages]
  );

  const pinned = useMemo(
    () => messages.filter((m) => m.pinned_at && !m.deleted_at && !m.is_announcement),
    [messages]
  );

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return messages;
    return messages.filter(
      (m) => (m.content || "").toLowerCase().includes(term) ||
        (m.announcement_title || "").toLowerCase().includes(term)
    );
  }, [messages, query]);

  /* ---------------------------------------------------------------------
     Writing
     --------------------------------------------------------------------- */

  function emitTyping() {
    const ch = channelRef.current;
    if (!ch) return;
    void ch.send({ type: "broadcast", event: "typing", payload: { user: currentUserId } });
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || !canPost || sending) return;

    setSending(true);
    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: currentUserId,
      content: text,
      ...(replyTo ? { reply_to: replyTo.id } : {}),
    });

    setSending(false);
    if (error) {
      toast.error("That message could not be sent. " + error.message);
      return;
    }
    setDraft("");
    setReplyTo(null);
  }

  async function handleFile(file: File) {
    if (!canPost) return;

    const path = `${currentUserId}/group_${Date.now()}_${file.name}`;
    const { error: uploadError } = await supabase.storage
      .from("chat-files")
      .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });

    if (uploadError) {
      toast.error("That file could not be shared. " + uploadError.message);
      return;
    }

    // The site knows three kinds of attachment: a picture, a video and a
    // file. Anything else is a file.
    const kind = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("video/")
        ? "video"
        : "file";

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: currentUserId,
      content: "",
      attachment_url: path,
      attachment_kind: kind,
      attachment_name: file.name,
      attachment_size: file.size,
    });

    if (error) {
      toast.error("That file could not be shared. " + error.message);
      return;
    }
    toast.success("Shared with the group.");
  }

  async function handleReact(messageId: string, emoji: string) {
    setReactingTo(null);
    const mine = (reactions[messageId] || []).find((r) => r.user_id === currentUserId);

    if (mine?.emoji === emoji) {
      await supabase.from("message_reactions").delete().eq("id", mine.id);
      return;
    }

    if (mine) {
      await supabase.from("message_reactions").update({ emoji }).eq("id", mine.id);
      return;
    }

    await supabase
      .from("message_reactions")
      .upsert(
        { conversation_id: conversationId, message_id: messageId, user_id: currentUserId, emoji },
        { onConflict: "message_id,user_id" }
      );
  }

  async function handleEditSave() {
    if (!editing) return;
    const text = editText.trim();
    if (!text) return;

    const { error } = await supabase
      .from("messages")
      .update({ content: text, edited_at: new Date().toISOString() })
      .eq("id", editing.id);

    if (error) {
      toast.error("That message could not be changed. " + error.message);
      return;
    }
    setEditing(null);
    setEditText("");
  }

  async function handleDelete(message: ChatMessage) {
    const { error } = await supabase
      .from("messages")
      .update({ deleted_at: new Date().toISOString(), content: "" })
      .eq("id", message.id);

    if (error) {
      toast.error("That message could not be removed. " + error.message);
      return;
    }
    toast.success("The message was removed.");
  }

  async function handlePin(message: ChatMessage) {
    const pinning = !message.pinned_at;
    const { error } = await supabase
      .from("messages")
      .update({
        pinned_at: pinning ? new Date().toISOString() : null,
        pinned_by: pinning ? currentUserId : null,
      })
      .eq("id", message.id);

    if (error) {
      toast.error("That message could not be pinned. " + error.message);
    }
  }

  /* ---------------------------------------------------------------------
     The screen
     --------------------------------------------------------------------- */

  return (
    <div className="card p-0 overflow-hidden flex flex-col">
      {/* Pinned messages */}
      {pinned.length > 0 && (
        <div className="px-4 py-2 border-b" style={{ borderColor: "var(--border)" }}>
          <p className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1">
            <Pin className="w-3 h-3" />
            Pinned
          </p>
          {pinned.map((m) => (
            <p key={m.id} className="text-sm truncate">
              {m.sender?.display_name || "Someone"}: {m.content}
            </p>
          ))}
        </div>
      )}

      {/* Search */}
      <div className="px-4 py-2 border-b flex items-center gap-2" style={{ borderColor: "var(--border)" }}>
        {searching ? (
          <>
            <Search className="w-4 h-4 text-[var(--text-secondary)]" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this group…"
              className="input flex-1 py-1 text-sm"
              aria-label="Search this group"
            />
            <button
              onClick={() => { setSearching(false); setQuery(""); }}
              className="p-1 rounded-lg hover:bg-[var(--border)]"
              aria-label="Stop searching"
            >
              <X className="w-4 h-4" />
            </button>
          </>
        ) : (
          <Button size="sm" variant="ghost" icon={<Search className="w-4 h-4" />} onClick={() => setSearching(true)}>
            Search
          </Button>
        )}
      </div>

      {/* The messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: "58vh" }}>
        {/* Announcements sit at the top of the group chat. */}
        {announcements.length > 0 && (
          <div className="space-y-2 pb-2" style={{ borderBottom: "1px solid var(--border)" }}>
            {announcements.map((m) => (
              <div
                key={m.id}
                className="rounded-xl p-3"
                style={{ backgroundColor: "var(--bg)" }}
              >
                <p className="flex items-center gap-1.5 text-xs font-bold text-brand-gold-500 mb-1">
                  <Megaphone className="w-3.5 h-3.5" />
                  {m.announcement_title || "Announcement"}
                </p>
                <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">{m.content}</p>
                <p className="text-[10px] text-[var(--text-secondary)] mt-1">
                  {m.sender?.display_name || "Someone"} · {formatRelativeTime(m.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-[var(--text-secondary)]">Loading the conversation…</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            {query ? "Nothing in this group matches that." : "No messages yet. Say the first thing."}
          </p>
        ) : (
          visible.map((msg) => {
            const deleted = !!msg.deleted_at;
            const quoted = msg.reply_to ? byId[msg.reply_to] : null;
            const mine = msg.sender_id === currentUserId;
            const list = reactions[msg.id] || [];

            return (
              <div key={msg.id} className={`flex gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                <Avatar
                  src={msg.sender?.avatar_url}
                  name={msg.sender?.display_name || "Someone"}
                  gender={msg.sender?.gender ?? null}
                  size={32}
                  userId={msg.sender_id}
                  username={msg.sender?.username ?? null}
                />

                <div className={`min-w-0 max-w-[80%] ${mine ? "items-end text-right" : ""} flex flex-col`}>
                  {!mine && (
                    <span className="text-xs font-semibold text-[var(--text-secondary)] mb-0.5">
                      {msg.sender?.display_name || "Someone"}
                    </span>
                  )}

                  <div
                    className="rounded-2xl px-3 py-2 text-sm text-left"
                    style={{
                      backgroundColor: mine ? "rgb(var(--a-800))" : "var(--bg)",
                      color: mine ? "#fff" : "var(--text-primary)",
                    }}
                  >
                    {msg.is_announcement && (
                      <p className="flex items-center gap-1 text-xs font-bold mb-1 opacity-90">
                        <Megaphone className="w-3 h-3" />
                        {msg.announcement_title || "Announcement"}
                      </p>
                    )}

                    {msg.forwarded_from && (
                      <p className="text-xs opacity-70 mb-1">Forwarded from another chat</p>
                    )}

                    {quoted && !deleted && (
                      <p className="text-xs opacity-80 border-l-2 pl-2 mb-1 truncate">
                        {quoted.sender?.display_name || "Someone"}: {quoted.content}
                      </p>
                    )}

                    {editing?.id === msg.id ? (
                      <div className="space-y-2">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="input text-sm min-h-[60px]"
                          aria-label="Change the message"
                        />
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => void handleEditSave()}>Save</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                        </div>
                      </div>
                    ) : deleted ? (
                      <p className="italic opacity-70">This message was removed.</p>
                    ) : (
                      <>
                        {msg.content && <p className="whitespace-pre-wrap break-words">{msg.content}</p>}

                        {msg.attachment_url && (
                          <Attachment
                            url={urls[msg.attachment_url]}
                            path={msg.attachment_url}
                            kind={msg.attachment_kind}
                            name={msg.attachment_name}
                          />
                        )}
                      </>
                    )}

                    <p className="text-[10px] opacity-60 mt-1">
                      {formatRelativeTime(msg.created_at)}
                      {msg.edited_at && !deleted ? " · edited" : ""}
                    </p>
                  </div>

                  {/* Reactions */}
                  {list.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {list.map((r) => (
                        <button
                          key={r.id}
                          onClick={() => void handleReact(msg.id, r.emoji)}
                          className={`px-2 py-0.5 rounded-full text-xs border ${
                            r.user_id === currentUserId
                              ? "border-brand-green-800 dark:border-brand-gold-400"
                              : ""
                          }`}
                          style={{ borderColor: "var(--border)" }}
                        >
                          {r.emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* What can be done with this message */}
                  {!deleted && (
                    <div className="flex items-center gap-1 mt-1 text-xs">
                      <button
                        onClick={() => setReplyTo(msg)}
                        className="p-1 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                        aria-label="Reply to this message"
                        title="Reply"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => { setReactingTo(msg.id); setReplyTo(null); }}
                        className="p-1 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                        aria-label="React to this message"
                        title="React"
                      >
                        <Smile className="w-3.5 h-3.5" />
                      </button>
                      {mine && (
                        <>
                          <button
                            onClick={() => { setEditing(msg); setEditText(msg.content); }}
                            className="p-1 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                            aria-label="Change this message"
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => void handleDelete(msg)}
                            className="p-1 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                            aria-label="Remove this message"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      {(canPin || mine) && (
                        <button
                          onClick={() => void handlePin(msg)}
                          className={`p-1 rounded-lg hover:bg-[var(--border)] ${msg.pinned_at ? "text-brand-gold-500" : "text-[var(--text-secondary)]"}`}
                          aria-label={msg.pinned_at ? "Unpin this message" : "Pin this message"}
                          title="Pin"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => setForwarding(msg)}
                        className="p-1 rounded-lg hover:bg-[var(--border)] text-[var(--text-secondary)]"
                        aria-label="Forward this message"
                        title="Forward"
                      >
                        <Forward className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* The emoji picker */}
                  {reactingTo === msg.id && (
                    <div className="flex gap-1 mt-1 p-1 rounded-xl bg-[var(--bg)] border" style={{ borderColor: "var(--border)" }}>
                      {REACTION_EMOJIS.map((e) => (
                        <button
                          key={e}
                          onClick={() => void handleReact(msg.id, e)}
                          className="p-1 rounded-lg hover:bg-[var(--border)] text-lg"
                          aria-label={`React with ${e}`}
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {peersTyping.length > 0 && (
          <p className="text-xs text-[var(--text-secondary)] italic">
            {peersTyping.length === 1 ? "Somebody is typing…" : "Several people are typing…"}
          </p>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Forward */}
      {forwarding && (
        <ForwardDialog
          message={forwarding}
          currentUserId={currentUserId}
          onClose={() => setForwarding(null)}
          onDone={() => { setForwarding(null); toast.success("Forwarded."); }}
        />
      )}

      {/* The writer */}
      <div className="border-t p-3 space-y-2" style={{ borderColor: "var(--border)" }}>
        {replyTo && (
          <div className="flex items-center gap-2 text-xs rounded-lg px-2 py-1" style={{ backgroundColor: "var(--bg)" }}>
            <Reply className="w-3 h-3 text-[var(--text-secondary)]" />
            <span className="flex-1 truncate">
              Replying to {replyTo.sender?.display_name || "somebody"}: {replyTo.content}
            </span>
            <button onClick={() => setReplyTo(null)} aria-label="Cancel the reply">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!canPost ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Only the administrators of this group can write here.
          </p>
        ) : (
          <div className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void handleFile(f);
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="p-2 rounded-xl hover:bg-[var(--border)] text-[var(--text-secondary)]"
              aria-label="Share a file"
              title="Share a file"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <textarea
              value={draft}
              onChange={(e) => { setDraft(e.target.value); emitTyping(); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Write a message to the group…"
              className="input flex-1 min-h-[42px] max-h-32 py-2 text-sm resize-none"
              rows={1}
              aria-label="Write a message"
            />

            <Button onClick={() => void handleSend()} loading={sending} aria-label="Send">
              <Send className="w-4 h-4" />
            </Button>
          </div>
        )}

        {canAnnounce && (
          <p className="text-[11px] text-[var(--text-secondary)]">
            Announcements are posted from the Announcements tab.
          </p>
        )}
      </div>
    </div>
  );
}

function Attachment({
  url,
  path,
  kind,
  name,
}: {
  url?: string;
  path: string;
  kind: string | null;
  name: string | null;
}) {
  if (kind === "image" && url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={name || ""} className="rounded-xl max-h-56 object-cover mt-1" />
    );
  }
  if (kind === "video" && url) {
    return <video src={url} controls className="rounded-xl max-h-56 mt-1" />;
  }
  return (
    <a
      href={url || "#"}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 mt-1 text-xs underline"
      aria-label={name || "A shared file"}
    >
      <FileText className="w-4 h-4" />
      {name || path.split("/").pop() || "File"}
      <Download className="w-3 h-3" />
    </a>
  );
}

/**
 * Forwarding a message to another chat.
 *
 * The list of chats is the reader's own inbox, so a message can only be
 * forwarded to a conversation the reader is part of.
 */
function ForwardDialog({
  message,
  currentUserId,
  onClose,
  onDone,
}: {
  message: ChatMessage;
  currentUserId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const supabase = createClient();
  const [targets, setTargets] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      // The reader's own chats, gathered through their participant rows.
      const { data } = await supabase
        .from("conversation_participants")
        .select("conversation:conversations(id, is_group, group:groups(name))")
        .eq("user_id", currentUserId);

      const list: { id: string; name: string; kind: string }[] = [];
      (data || []).forEach((row: any) => {
        const conv = row.conversation;
        if (!conv) return;
        list.push({
          id: conv.id,
          name: conv.group?.name || "A chat",
          kind: conv.is_group ? "group" : "chat",
        });
      });
      setTargets(list);
    })();
  }, [currentUserId, supabase]);

  async function forwardTo(conversationId: string) {
    setBusy(conversationId);
    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: currentUserId,
      content: message.content,
      attachment_url: message.attachment_url,
      attachment_kind: message.attachment_kind,
      attachment_name: message.attachment_name,
      attachment_size: message.attachment_size,
      forwarded_from: message.id,
    });
    setBusy(null);
    if (error) {
      toast.error("That message could not be forwarded. " + error.message);
      return;
    }
    onDone();
  }

  return (
    <div className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4">
      <div className="card w-full max-w-md p-5 space-y-3 max-h-[80vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold">Forward this message</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--border)]" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] truncate">
          {message.content || message.attachment_name || "A message"}
        </p>

        {targets.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">There is no chat to forward it to.</p>
        ) : (
          <div className="space-y-1">
            {targets.map((t) => (
              <button
                key={t.id}
                onClick={() => void forwardTo(t.id)}
                disabled={busy === t.id}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--border)] text-sm flex items-center gap-2"
              >
                {t.kind === "group" ? (
                  <Megaphone className="w-4 h-4 text-[var(--text-secondary)]" />
                ) : (
                  <Reply className="w-4 h-4 text-[var(--text-secondary)]" />
                )}
                {t.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
