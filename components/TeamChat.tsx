"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Send, UserPlus, Users, Plus, MessageSquare } from "lucide-react";
import { sendMessage, getMessages } from "@/app/actions/chat";
import { pingPresence, getTeamPresence } from "@/app/actions/presence";
import TeamSwitcher from "./TeamSwitcher";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";

interface Sender {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
}

interface Message {
  id: string;
  text: string;
  teamId: string;
  createdAt: Date;
  sender: Sender;
}

interface Profile {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
}

interface TeamTask {
  id: string;
  title: string;
  column: string;
  priority: string;
  dueDate: string | Date | null;
  assignee?: {
    id: string;
    name: string | null;
    avatarUrl: string | null;
  } | null;
}

interface TeamChatProps {
  teamId: string;
  teamName: string;
  initialMessages: (Omit<Message, "createdAt"> & { createdAt: string | Date })[];
  currentUser: Profile | null;
  allProfiles: Profile[];
  userTeams: Array<{ id: string; name: string }>;
  teamTasks?: TeamTask[];
}

export default function TeamChat({
  teamId,
  teamName,
  initialMessages,
  currentUser,
  allProfiles,
  userTeams,
  teamTasks = [],
}: TeamChatProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>(
    initialMessages.map((m) => ({
      ...m,
      createdAt: new Date(m.createdAt),
    }))
  );
  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);

  // Presence tracking
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const lastActivityRef = useRef<number | null>(null);
  const lastPingRef = useRef<number>(0);


  // Partition tasks
  const activeTasks = teamTasks.filter((t) =>
    ["in-progress", "review"].includes(t.column?.toLowerCase())
  );
  const activeTaskIds = new Set(activeTasks.map((t) => t.id));
  // A task already listed under active work is not repeated under attention.
  const stuckTasks = teamTasks.filter(
    (t) =>
      ["critical", "high"].includes(t.priority?.toLowerCase()) &&
      t.column?.toLowerCase() !== "completed" &&
      !activeTaskIds.has(t.id)
  );

  const onlineCount = allProfiles.filter((p) => onlineUsers[p.id]).length;
  const onlineDot = onlineCount > 0 ? "bg-emerald-500" : "bg-zinc-300";

  const chatEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // --- Presence: heartbeat + polling ---
  const handleActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    if (!currentUser) return;

    lastActivityRef.current = Date.now();

    const activityEvents = [
      "mousemove", "mousedown", "keydown",
      "scroll", "touchstart", "click",
    ] as const;
    activityEvents.forEach((e) =>
      window.addEventListener(e, handleActivity, { passive: true })
    );

    // Send initial ping immediately
    pingPresence().catch(() => {});
    lastPingRef.current = Date.now();

    // Every 2s: ping if the user was active in the last 5s. At most one DB
    // write per 10s per user keeps presence from becoming a write amplifier.
    const heartbeatInterval = setInterval(() => {
      const now = Date.now();
      const lastActivity = lastActivityRef.current ?? now;
      const isInactive = now - lastActivity > 5_000;
      const recentlyPinged = now - lastPingRef.current < 10_000;
      if (!isInactive && !recentlyPinged) {
        pingPresence().catch(() => {});
        lastPingRef.current = now;
      }
    }, 2_000);

    // Fetch real presence from DB every 10s
    const fetchPresence = async () => {
      try {
        const presence = await getTeamPresence(teamId);
        setOnlineUsers(presence);
      } catch {}
    };
    fetchPresence();
    const presenceInterval = setInterval(fetchPresence, 10_000);

    return () => {
      activityEvents.forEach((e) =>
        window.removeEventListener(e, handleActivity)
      );
      clearInterval(heartbeatInterval);
      clearInterval(presenceInterval);
    };
  }, [teamId, currentUser, handleActivity]);

  // Poll for real messages from DB every 5 seconds
  useEffect(() => {
    const poll = setInterval(async () => {
      try {
        const latest = await getMessages(teamId);
        setMessages((prev) => {
          if (latest.length !== prev.length) return latest;
          return prev;
        });
      } catch {
        // silently ignore polling errors
      }
    }, 5000);

    return () => clearInterval(poll);
  }, [teamId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !currentUser || isSending) return;

    const currentText = inputText.trim();
    setInputText("");
    setIsSending(true);

    const optimisticMessage: Message = {
      id: `optimistic-${Date.now()}`,
      text: currentText,
      teamId,
      createdAt: new Date(),
      sender: {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
      },
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const realMessage = await sendMessage(teamId, currentText);
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === optimisticMessage.id
            ? { ...realMessage, createdAt: new Date(realMessage.createdAt) }
            : msg
        )
      );
    } catch (err) {
      console.error("Failed to send message:", err);
      setMessages((prev) =>
        prev.filter((msg) => msg.id !== optimisticMessage.id)
      );
      toast({
        title: "Failed to Send Message",
        message: "Your message could not be delivered.",
        type: "error",
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] w-full flex-col bg-white md:h-[calc(100vh-2px)]">
      {/* Header */}
      <header className="flex flex-col gap-3 px-4 py-4 border-b border-zinc-100 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            Workspace
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight text-zinc-950 sm:text-xl">
              {teamName}
            </h1>
            <TeamSwitcher currentTeamId={teamId} teams={userTeams} compact />
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500">
            <span className={`inline-block size-1.5 rounded-full ${onlineDot}`} />
            Team chat, roster and live task activity.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => router.push("/teams?new=true")}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-700 hover:text-zinc-950 bg-white border border-zinc-200 hover:border-zinc-300 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New workspace</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const inviteUrl = `${window.location.origin}/invite/${teamId}`;
              navigator.clipboard.writeText(inviteUrl);
              toast({
                title: "Invite Link Copied",
                message: "The team invite link has been copied to your clipboard.",
                type: "success",
              });
            }}
            className="flex cursor-pointer items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-ink"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite member</span>
          </button>
        </div>
      </header>

      {/* Main Split Pane */}
      <div className="flex flex-1 overflow-hidden">
        {/* Mobile online count indicator */}
        <div className="md:hidden border-b border-zinc-100 px-4 py-2 w-full absolute z-10 bg-white">
          <button
            type="button"
            onClick={() => router.push(`/teams/${teamId}/members`)}
            className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span className={`inline-block size-1.5 rounded-full ${onlineDot}`} />
            <span className="text-zinc-700">{onlineCount} online</span>
          </button>
        </div>

        {/* Left Sidebar: Directory Roster (desktop) */}
        <aside className="hidden w-80 flex-col overflow-y-auto border-r border-zinc-100 bg-[#fbfbfd] p-4 md:flex">
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Directory ({onlineCount} online)
            </h2>
            <button
              onClick={() => router.push(`/teams/${teamId}/members`)}
              className="cursor-pointer text-[11px] font-semibold text-brand transition-colors hover:text-brand-ink"
            >
              Manage
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {allProfiles.map((member) => {
              const memberName = member.name || member.email.split("@")[0];
              const memberInitials =
                memberName
                  .split(/\s+/)
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase() || "UN";

              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between rounded-lg border border-transparent bg-white p-2.5 shadow-[0_1px_2px_rgba(16,16,24,0.04)] transition-all hover:border-zinc-200"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      {member.avatarUrl ? (
                        <img
                          src={member.avatarUrl}
                          alt={memberName}
                          className="w-8 h-8 rounded-full object-cover border border-zinc-100"
                        />
                      ) : (
                        <div className="flex size-8 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white">
                          {memberInitials}
                        </div>
                      )}
                      <span className={`absolute bottom-0 right-0 w-2 h-2 rounded-full border border-white ${onlineUsers[member.id] ? "bg-emerald-500" : "bg-zinc-300"}`} />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-semibold text-zinc-800 truncate">
                        {memberName}
                      </span>
                      <span className="text-xs text-zinc-400 truncate">
                        {member.email}
                      </span>
                    </div>
                  </div>
                  {member.id === currentUser?.id && (
                    <span className="rounded-md bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-brand-ink">
                      You
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center: Chat */}
        <main className="flex-1 flex flex-col bg-white overflow-hidden">


          {/* Messages */}
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-6">
            {messages.length === 0 && (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center">
                <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/10">
                  <MessageSquare />
                </span>
                <p className="text-sm font-medium text-zinc-700">
                  No messages yet
                </p>
                <p className="max-w-xs text-xs text-zinc-500">
                  Say hello to {teamName} — messages are visible to everyone in
                  this workspace.
                </p>
              </div>
            )}
            {messages.map((msg) => {
              const isOwn = msg.sender.id === currentUser?.id;
              const senderName =
                msg.sender.name || msg.sender.email.split("@")[0];
              const senderInitials =
                senderName
                  .split(/\s+/)
                  .map((p) => p[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase() || "US";

              const timeString = msg.createdAt.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });

              const Avatar = () =>
                msg.sender.avatarUrl ? (
                  <img
                    src={msg.sender.avatarUrl}
                    alt={senderName}
                    className="w-8 h-8 rounded-full object-cover border border-zinc-200 shrink-0"
                  />
                ) : (
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-900 text-xs font-semibold text-white">
                    {senderInitials}
                  </div>
                );

              return (
                <div
                  key={msg.id}
                  className={`flex w-full items-end gap-2.5 animate-in fade-in slide-in-from-bottom-2 duration-200 ${
                    isOwn ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  <Avatar />

                  <div
                    className={`flex flex-col max-w-[75%] ${
                      isOwn ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`flex items-baseline gap-1.5 mb-1 ${
                        isOwn ? "flex-row-reverse" : "flex-row"
                      }`}
                    >
                      <span className="text-xs font-semibold text-zinc-900">
                        {isOwn ? "You" : senderName}
                      </span>
                      <span className="text-xs font-mono text-zinc-400">
                        {timeString}
                      </span>
                    </div>
                    <p
                      className={`text-sm leading-relaxed px-3.5 py-2.5 ${
                        isOwn
                          ? "bg-brand text-white rounded-2xl rounded-br-sm shadow-sm"
                          : "bg-white text-zinc-800 rounded-2xl rounded-bl-sm border border-zinc-200/80 shadow-[0_1px_2px_rgba(16,16,24,0.04)]"
                      }`}
                    >
                      {msg.text}
                    </p>
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Input */}
          <div className="p-4 border-t border-zinc-100 bg-white">
            {currentUser ? (
              <form
                onSubmit={handleSend}
                className="relative flex items-center w-full max-w-4xl mx-auto"
              >
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Message ${teamName}...`}
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-white pl-4 pr-12 text-sm text-zinc-900 transition-all placeholder:text-zinc-400 focus:border-brand focus:outline-hidden focus:ring-1 focus:ring-brand/25"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || isSending}
                  className="absolute right-2 cursor-pointer rounded-lg bg-brand p-1.5 text-white transition-colors hover:bg-brand-ink disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div className="text-center py-2 text-sm text-zinc-500">
                You must be signed in to contribute to this chat channel.
              </div>
            )}
          </div>
        </main>

        {/* Right Sidebar: Task Activity (desktop) */}
        <aside className="hidden w-80 flex-col overflow-y-auto border-l border-zinc-100 bg-[#fbfbfd] p-4 lg:flex">
          <h2 className="mb-4 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
            Task activity
          </h2>

          <div className="space-y-6">
            <div>
              <h3 className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand">
                <span>Active work ({activeTasks.length})</span>
              </h3>
              {activeTasks.length === 0 ? (
                <p className="text-xs text-zinc-400 px-1 py-2 italic">
                  No tasks currently in progress.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {activeTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-lg border border-zinc-200/80 bg-white p-3 transition-all hover:border-zinc-300"
                    >
                      <div className="flex justify-between items-start mb-1 gap-2">
                        <span className="font-mono text-[10px] font-medium text-zinc-400">
                          {task.id}
                        </span>
                        <span className="rounded-md bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-brand-ink">
                          {task.column.replace("-", " ")}
                        </span>
                      </div>
                      <h4 className="text-xs font-medium text-zinc-800 leading-snug line-clamp-2">
                        {task.title}
                      </h4>
                                              <div className="mt-2 text-[11px] text-zinc-500">
                          {task.assignee?.name || "Unassigned"}
                        </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-600">
                <span>Needs attention ({stuckTasks.length})</span>
              </h3>
              {stuckTasks.length === 0 ? (
                <p className="text-xs text-zinc-400 px-1 py-2 italic">
                  No blocked or high priority work.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {stuckTasks.map((task) => {
                    const isCritical =
                      task.priority?.toLowerCase() === "critical";
                    return (
                      <div
                        key={task.id}
                        className="rounded-lg border border-zinc-200/80 bg-white p-3 transition-all hover:border-zinc-300"
                      >
                        <div className="mb-1 flex items-start justify-between gap-2">
                          <span className="font-mono text-[10px] font-medium text-zinc-400">
                            {task.id}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${
                              isCritical
                                ? "bg-red-50 text-red-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {task.priority}
                          </span>
                        </div>
                        <h4 className="text-xs font-medium text-zinc-800 leading-snug line-clamp-2">
                          {task.title}
                        </h4>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                          <span>
                            Owner: {task.assignee?.name || "Unassigned"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
