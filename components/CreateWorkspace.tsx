"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createTeam } from "@/app/actions/chat";
import { ShieldCheck, Zap, Check, Copy, ArrowRight } from "lucide-react";
import VertexIcon from "./iconComp/Vertex";

export default function CreateWorkspace() {
  const router = useRouter();
  const [workspaceName, setWorkspaceName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [createdTeam, setCreatedTeam] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const inviteLink = createdTeam
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/invite/${createdTeam.id}`
    : "";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceName.trim()) {
      setErrorMsg("Workspace name is required.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const team = await createTeam(workspaceName.trim());
      setCreatedTeam({ id: team.id, name: team.name });
      router.refresh();
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : "Failed to create workspace. Please try again.";
      setErrorMsg(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy invite link", err);
    }
  };

  const handleContinue = () => {
    if (createdTeam) {
      router.push(`/teams/${createdTeam.id}/collab`);
    }
  };

  return (
    <div className="w-full max-w-lg animate-in rounded-xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(16,16,24,0.04)] transition-all duration-300 fade-in slide-in-from-bottom-4 sm:p-8">
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="mb-4 flex shrink-0 items-center justify-center rounded-xl bg-brand p-3 text-white shadow-sm">
          <VertexIcon />
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950">
          {createdTeam ? "Workspace ready" : "Create a workspace"}
        </h2>
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-zinc-500">
          {createdTeam
            ? "Anyone with the invite link can join once they sign in."
            : "One shared place for your projects, board and team chat."}
        </p>
      </div>

      {createdTeam ? (
        <div className="space-y-5">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-zinc-700">
              Invite link
            </label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={inviteLink}
                onFocus={(e) => e.target.select()}
                className="h-10 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 transition-all focus:border-brand focus:outline-hidden focus:ring-1 focus:ring-brand/25"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="h-10 shrink-0 flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 transition-all shadow-xs cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Anyone with this link can join &quot;{createdTeam.name}&quot;
              after signing in to Vertex.
            </p>
          </div>

          <button
            type="button"
            onClick={handleContinue}
            className="mt-4 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand text-sm font-semibold text-white shadow-sm transition-all hover:bg-brand-ink"
          >
            Go to workspace
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <form onSubmit={handleCreate} className="space-y-5">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-600">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="ws-name"
              className="text-xs font-semibold text-zinc-700"
            >
              Workspace name
            </label>
            <input
              id="ws-name"
              type="text"
              required
              placeholder="e.g. Engineering core"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              className="h-10 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 shadow-xs transition-all placeholder:text-zinc-400 focus:border-brand focus:outline-hidden focus:ring-1 focus:ring-brand/25"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !workspaceName.trim()}
            className="mt-4 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand text-sm font-semibold text-white shadow-sm transition-all hover:bg-brand-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "Creating workspace…" : "Create workspace"}
          </button>
        </form>
      )}

      {/* What you get */}
      <div className="mt-8 grid grid-cols-1 gap-4 border-t border-zinc-100 pt-6 text-left sm:grid-cols-2">
        <div className="flex gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          <div>
            <h5 className="text-xs font-semibold text-zinc-800">Private by default</h5>
            <p className="mt-0.5 text-xs leading-normal text-zinc-500">
              Only members can open the workspace projects and chat.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Zap className="mt-0.5 size-4 shrink-0 text-brand" />
          <div>
            <h5 className="text-xs font-semibold text-zinc-800">Invite by link</h5>
            <p className="mt-0.5 text-xs leading-normal text-zinc-500">
              Share one link and teammates can join after signing in.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}