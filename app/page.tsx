import VertexIcon from "@/components/iconComp/Vertex";
import {
  ArrowRight,
  Columns3,
  FolderKanban,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { getSessionUserId } from "@/lib/auth/session-user";
import { prisma } from "@/lib/prisma";
import AnimatedHero from "@/components/animations/AnimatedHero";
import RevealOnScroll from "@/components/animations/RevealOnScroll";
import LandingKanban from "@/components/landing/LandingKanban";

const features = [
  {
    icon: Columns3,
    title: "A board that keeps up",
    description:
      "Drag tasks across Backlog, Todo, In Progress, Review and Completed. Changes apply instantly and revert cleanly if the save fails.",
  },
  {
    icon: FolderKanban,
    title: "Projects with context",
    description:
      "Every project holds its own board, workflow map, members and goal — so work never bleeds between teams.",
  },
  {
    icon: Users,
    title: "Built for small teams",
    description:
      "Invite teammates to a workspace, discuss work in task comments and team chat, and see activity as it happens.",
  },
];

export default async function Home() {
  const userId = await getSessionUserId();
  let user = null;

  if (userId) {
    user = await prisma.profile.findUnique({
      where: { id: userId },
      select: { name: true, email: true, avatarUrl: true },
    });
  }

  const displayName = user?.name || user?.email?.split("@")[0] || "User";
  const initials =
    displayName
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U";

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-[#fbfbfd] text-zinc-950">
      {/* Ambient brand glow behind the hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(60%_100%_at_50%_0%,rgba(91,91,214,0.10),transparent_70%)]"
      />

      <header className="sticky top-0 z-20 border-b border-zinc-200/60 bg-white/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2">
            <VertexIcon />
            <span className="text-[15px] font-semibold tracking-tight">
              Vertex
            </span>
          </Link>

          <nav className="flex items-center gap-1.5">
            {user ? (
              <Link
                href="/home"
                className="group flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition-colors hover:bg-zinc-100"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={displayName}
                    className="size-7 rounded-full border border-zinc-200 object-cover"
                  />
                ) : (
                  <span className="flex size-7 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-semibold text-white">
                    {initials}
                  </span>
                )}
                <span className="hidden text-sm font-medium text-zinc-700 sm:inline">
                  Open workspace
                </span>
                <ArrowRight className="size-3.5 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/signIn"
                  className="rounded-lg px-3 py-2 text-sm font-medium text-zinc-600 transition-colors hover:text-zinc-950"
                >
                  Sign in
                </Link>
                <Link
                  href="/signUp"
                  className="rounded-lg bg-zinc-950 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-zinc-800"
                >
                  Get started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="mx-auto flex max-w-3xl flex-col items-center px-4 pb-6 pt-16 text-center sm:pt-24">
        <AnimatedHero>
          <div className="flex flex-col items-center">
            <span className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600 shadow-sm">
              <span className="size-1.5 rounded-full bg-brand" />
              Project management for engineering teams
            </span>

            <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
              Plan the work.
              <br />
              <span className="text-zinc-400">Ship it together.</span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-500 sm:text-lg">
              Vertex is a focused workspace for small engineering teams — a
              kanban board, workflow map, discussions and activity in one calm
              place.
            </p>

            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
              <Link
                href={user ? "/home" : "/signUp"}
                className="group inline-flex items-center gap-2 rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-px hover:bg-zinc-800 hover:shadow-md"
              >
                {user ? "Open your workspace" : "Start free"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href={user ? "/home" : "/signIn"}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50"
              >
                {user ? "Go to board" : "I have an account"}
              </Link>
            </div>
          </div>
        </AnimatedHero>
      </section>

      {/* Live board preview */}
      <RevealOnScroll className="mx-auto max-w-6xl px-4 pb-20" distance={28}>
        <div className="relative">
          <div
            aria-hidden="true"
            className="absolute -inset-x-6 -top-4 bottom-8 -z-10 rounded-[28px] bg-gradient-to-b from-brand/10 via-transparent to-transparent blur-2xl"
          />
          <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_30px_80px_-40px_rgba(16,16,24,0.4)]">
            <div className="flex items-center gap-3 border-b border-zinc-100 bg-zinc-50/80 px-4 py-2.5">
              <div className="flex gap-1.5">
                <span className="size-2.5 rounded-full bg-red-400/80" />
                <span className="size-2.5 rounded-full bg-amber-400/80" />
                <span className="size-2.5 rounded-full bg-emerald-400/80" />
              </div>
              <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-400 ring-1 ring-zinc-200/70">
                vertex / board
              </span>
              <span className="ml-auto text-[10px] font-medium text-zinc-400">
                Drag a card to try it
              </span>
            </div>
            <div className="p-4">
              <LandingKanban />
            </div>
          </div>
        </div>
      </RevealOnScroll>

      {/* Features */}
      <section className="border-t border-zinc-200/70 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:py-20">
          <div className="mb-10 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              What is inside
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Everything an MVP board needs, nothing it does not
            </h2>
          </div>

          <RevealOnScroll className="grid grid-cols-1 gap-4 md:grid-cols-3" stagger>
            {features.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="rounded-xl border border-zinc-200/80 bg-[#fbfbfd] p-5 transition-colors hover:border-zinc-300"
              >
                <span className="flex size-9 items-center justify-center rounded-lg bg-white text-brand ring-1 ring-zinc-200/80">
                  <Icon className="size-4" />
                </span>
                <h3 className="mt-4 text-sm font-semibold text-zinc-900">
                  {title}
                </h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">
                  {description}
                </p>
              </div>
            ))}
          </RevealOnScroll>

          <div className="mt-8 flex items-center gap-2 text-xs text-zinc-400">
            <ShieldCheck className="size-4" />
            Self-hosted authentication with signed sessions and scrypt-hashed
            passwords.
          </div>
        </div>
      </section>

      <footer className="border-t border-zinc-200/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs text-zinc-500 sm:flex-row">
          <div className="flex items-center gap-2">
            <VertexIcon />
            <span className="font-medium text-zinc-700">Vertex</span>
            <span className="text-zinc-400">·</span>
            <span>© {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/signIn" className="transition-colors hover:text-zinc-900">
              Sign in
            </Link>
            <Link href="/signUp" className="transition-colors hover:text-zinc-900">
              Create account
            </Link>
            <a
              href="https://github.com/0xfirewalldev/KanbanTool"
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-zinc-900"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </main>
  );
}
