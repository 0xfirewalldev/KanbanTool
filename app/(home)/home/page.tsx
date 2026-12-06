import StatsCard from "@/components/StatsCard";
import KanbanBoard from "@/components/KanbanBoard";
import NotificationBell from "@/components/NotificationBell";
import HelpPanel from "@/components/HelpPanel";
import { getNotifications } from "@/app/actions/notifications";
import { getStats } from "@/app/actions/stats";
import { getSessionUserId } from "@/lib/auth/session-user";
import { prisma } from "@/lib/prisma";
import { getProjects } from "@/app/actions/tasks";
import { getUserTeams } from "@/app/actions/chat";

function greeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function HomePage() {
  const userId = await getSessionUserId();

  const [initialNotifications, stats, userTeams] = await Promise.all([
    getNotifications(),
    getStats(),
    userId ? getUserTeams() : Promise.resolve([]),
  ]);

  let currentUser = null;
  if (userId) {
    currentUser = await prisma.profile.findUnique({ where: { id: userId } });
  }

  const initialProjects = await getProjects();

  const now = new Date();
  const firstName = currentUser?.name?.split(/\s+/)[0] || null;
  const today = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <section className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            {today}
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950">
            {greeting(now)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Here is what is moving across your projects.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <NotificationBell initialNotifications={initialNotifications} />
          <HelpPanel />
        </div>
      </header>

      <div className="mt-6">
        <StatsCard {...stats} />
      </div>

      <div className="mt-8">
        <KanbanBoard
          projects={initialProjects}
          currentUser={currentUser}
          userTeams={userTeams.map((t) => ({ id: t.id, name: t.name }))}
        />
      </div>
    </section>
  );
}
