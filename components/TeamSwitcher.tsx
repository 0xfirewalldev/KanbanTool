"use client";

import { useRouter } from "next/navigation";
import { ChevronDown, ChevronsUpDown, Users, Link2, Check, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";

interface TeamSwitcherProps {
  currentTeamId: string;
  teams: Array<{ id: string; name: string }>;
  /** Icon-only trigger, for headers that already show the workspace name. */
  compact?: boolean;
}

export default function TeamSwitcher({
  currentTeamId,
  teams,
  compact = false,
}: TeamSwitcherProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);

  const handleTeamSwitch = (teamId: string) => {
    if (teamId === currentTeamId) {
      setIsOpen(false);
      return;
    }
    setSwitchingTo(teamId);
    setIsOpen(false);
    startTransition(() => {
      router.push(`/teams/${teamId}/collab`);
    });
  };

  const handleCopyInviteLink = async () => {
    const link = `${window.location.origin}/invite/${currentTeamId}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy invite link", err);
    }
  };

  const activeTeamName = teams.find((t) => t.id === currentTeamId)?.name || "Select Team";

  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        disabled={isPending}
        aria-label={compact ? "Switch workspace" : undefined}
        title={compact ? "Switch workspace" : undefined}
        className={
          compact
            ? "flex size-7 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 focus:outline-hidden disabled:cursor-wait disabled:opacity-70"
            : "flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 focus:outline-hidden disabled:cursor-wait disabled:opacity-70"
        }
      >
        {isPending ? (
          <Loader2 className="size-3.5 animate-spin text-zinc-400" />
        ) : compact ? (
          <ChevronsUpDown className="size-4" />
        ) : (
          <Users className="size-3.5 text-zinc-500" />
        )}
        {!compact && (
          <span>{isPending ? "Switching…" : activeTeamName}</span>
        )}
        {!isPending && !compact && (
          <ChevronDown className="size-3 text-zinc-400" />
        )}
      </button>

      {isOpen && (
        <>
          {/* Overlay to detect click outside */}
          <div 
            className="fixed inset-0 z-40" 
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute left-0 z-50 mt-1.5 w-56 animate-in rounded-lg border border-zinc-200/80 bg-white py-1 shadow-lg fade-in slide-in-from-top-1 duration-100 focus:outline-hidden">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Switch workspace
            </div>
            {teams.map((team) => (
              <button
                key={team.id}
                type="button"
                onClick={() => handleTeamSwitch(team.id)}
                disabled={isPending}
                className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-zinc-50 disabled:cursor-wait ${
                  currentTeamId === team.id ? "bg-brand-soft/60 font-semibold text-brand-ink" : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                {isPending && switchingTo === team.id ? (
                  <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />
                ) : (
                  <div className={`size-1.5 rounded-full ${currentTeamId === team.id ? "bg-brand" : "bg-transparent"}`} />
                )}
                {team.name}
              </button>
            ))}
            <div className="my-1 border-t border-zinc-100" />
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs text-zinc-600 transition-colors hover:bg-zinc-50 hover:text-zinc-950"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Invite link copied!
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-zinc-400" />
                  Copy invite link
                </>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  );
}