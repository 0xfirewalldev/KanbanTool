"use client";

import { useRef } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import TaskCard from "./TaskCard";
import { type Column, type Task } from "@/lib/types/kanban";
import {
  gsap,
  useGSAP,
  EASE,
  prefersReducedMotion,
  showWithoutMotion,
} from "@/lib/gsap";

export default function KanbanColumn({
  column,
  tasks,
  onAddTask,
  onTaskClick,
}: {
  column: Column;
  tasks: Task[];
  onAddTask: () => void;
  onTaskClick: (task: Task) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: column.id });
  const listRef = useRef<HTMLDivElement>(null);

  // Stagger task cards in on initial mount.
  useGSAP(
    () => {
      if (!listRef.current) return;
      const cards = listRef.current.querySelectorAll("[data-task-card]");
      if (!cards.length) return;

      if (prefersReducedMotion()) {
        showWithoutMotion(cards);
        return;
      }

      gsap.fromTo(
        cards,
        { autoAlpha: 0, y: 8 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.3,
          ease: EASE.smooth,
          stagger: 0.04,
          clearProps: "transform,opacity,visibility",
        },
      );
    },
    { dependencies: [], scope: listRef },
  );

  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-[520px] flex-col rounded-xl border bg-zinc-100/50 p-2 transition-colors ${
        isOver
          ? "border-brand/40 bg-brand-soft/70 ring-2 ring-brand/15"
          : "border-zinc-200/70"
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1.5 pt-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`size-2 shrink-0 rounded-full ${column.dotColor}`} />
          <h2 className="truncate text-[13px] font-semibold text-zinc-800">
            {column.title}
          </h2>
          <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-zinc-400 ring-1 ring-zinc-200/70">
            {tasks.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onAddTask}
          aria-label={`Add task to ${column.title}`}
          className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-white hover:text-zinc-900 hover:shadow-sm"
        >
          <Plus className="size-4" />
        </button>
      </div>

      <div
        ref={listRef}
        className="scrollbar-thin flex max-h-[calc(100vh-280px)] flex-1 flex-col gap-2 overflow-y-auto px-0.5 pb-1"
      >
        {tasks.length > 0 ? (
          tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onClick={() => onTaskClick(task)}
            />
          ))
        ) : (
          <button
            type="button"
            onClick={onAddTask}
            className="flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300/80 bg-white/40 px-3 py-6 text-center transition-colors hover:border-zinc-400 hover:bg-white"
          >
            <Plus className="size-4 text-zinc-400" />
            <span className="text-[11px] font-medium text-zinc-400">
              Add the first task
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
