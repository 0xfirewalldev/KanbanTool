"use client";

import { Layers, CheckCircle2, Users2, Activity } from "lucide-react";
import CountUp from "@/components/animations/CountUp";

interface Props {
  projects: number;
  openTasks: number;
  completedTasks: number;
  teamMembers: number;
}

export default function StatsCard({
  projects,
  openTasks,
  completedTasks,
  teamMembers,
}: Props) {
  const totalTasks = openTasks + completedTasks;
  const completion = totalTasks > 0 ? completedTasks / totalTasks : 0;

  const stats = [
    {
      name: "Active projects",
      value: projects,
      hint: "in your workspace",
      icon: Layers,
      tone: "text-blue-600 bg-blue-50 ring-blue-100",
    },
    {
      name: "Open tasks",
      value: openTasks,
      hint: "still in progress",
      icon: Activity,
      tone: "text-amber-600 bg-amber-50 ring-amber-100",
    },
    {
      name: "Completed",
      value: completedTasks,
      hint: "shipped total",
      icon: CheckCircle2,
      tone: "text-emerald-600 bg-emerald-50 ring-emerald-100",
    },
    {
      name: "Team members",
      value: teamMembers,
      hint: "across workspaces",
      icon: Users2,
      tone: "text-brand bg-brand-soft ring-brand/15",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map((stat) => {
        const IconComponent = stat.icon;
        return (
          <div
            key={stat.name}
            className="group relative flex flex-col gap-4 overflow-hidden rounded-xl border border-zinc-200/80 bg-white p-4 transition-all duration-200 hover:border-zinc-300 hover:shadow-[0_8px_24px_-16px_rgba(16,16,24,0.25)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  {stat.name}
                </p>
                <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 tabular-nums">
                  <CountUp value={stat.value} />
                </p>
              </div>
              <span
                className={`flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ${stat.tone}`}
              >
                <IconComponent aria-hidden="true" className="size-4" />
              </span>
            </div>

            {stat.name === "Completed" ? (
              <div className="mt-auto">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium">
                  <span className="text-zinc-400">Throughput</span>
                  <span className="font-mono text-zinc-500 tabular-nums">
                    {Math.round(completion * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out"
                    style={{
                      width: `${completion > 0 ? Math.max(completion * 100, 3) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <p className="mt-auto text-xs text-zinc-400">{stat.hint}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
