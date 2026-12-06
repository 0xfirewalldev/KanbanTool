"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  Calendar,
  MessageSquare,
  Paperclip,
  UserRound,
} from "lucide-react";
import { type Task, getLabelColor } from "@/lib/types/kanban";

const PRIORITY: Record<string, { label: string; dot: string; chip: string }> = {
  critical: {
    label: "Critical",
    dot: "bg-red-500",
    chip: "text-red-700 bg-red-50 ring-red-100",
  },
  high: {
    label: "High",
    dot: "bg-orange-500",
    chip: "text-orange-700 bg-orange-50 ring-orange-100",
  },
  medium: {
    label: "Medium",
    dot: "bg-blue-500",
    chip: "text-blue-700 bg-blue-50 ring-blue-100",
  },
  low: {
    label: "Low",
    dot: "bg-zinc-400",
    chip: "text-zinc-600 bg-zinc-50 ring-zinc-200",
  },
};

export default function TaskCard({
  task,
  onClick,
}: {
  task: Task;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: task.id, data: { column: task.column } });

  const style = { transform: CSS.Translate.toString(transform) };

  const displayName =
    task.assignee?.name ||
    task.assignee?.email?.split("@")[0] ||
    "Unassigned";
  const initials =
    displayName
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "UN";

  const priorityMeta =
    PRIORITY[task.priority?.toLowerCase() || "medium"] || PRIORITY.medium;

  const isBlocked =
    !!task.dependencies?.length &&
    task.dependencies.some((dep) => dep.column !== "completed");

  return (
    <article
      ref={setNodeRef}
      style={style}
      data-task-card
      onClick={() => {
        if (!isDragging) onClick();
      }}
      className={`group select-none ${isDragging ? "z-10 cursor-grabbing opacity-70" : "cursor-grab"}`}
      {...listeners}
      {...attributes}
    >
      <div
        className={`w-full rounded-lg border bg-white p-3.5 transition-all duration-150 ${
          isBlocked
            ? "border-zinc-200/80 border-l-2 border-l-red-500"
            : "border-zinc-200/80"
        } ${
          isDragging
            ? "shadow-lg ring-2 ring-brand/25"
            : "shadow-[0_1px_2px_rgba(16,16,24,0.04)] hover:-translate-y-px hover:border-zinc-300 hover:shadow-[0_8px_20px_-12px_rgba(16,16,24,0.28)]"
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            {task.id}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${priorityMeta.chip}`}
          >
            <span className={`size-1.5 rounded-full ${priorityMeta.dot}`} />
            {priorityMeta.label}
          </span>
        </div>

        <h3 className="text-[13px] font-medium leading-snug text-zinc-800 group-hover:text-zinc-950">
          {task.title}
        </h3>

        {isBlocked && (
          <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-red-600">
            <AlertTriangle className="size-3" />
            Blocked
          </span>
        )}

        {task.labels && task.labels.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {task.labels.slice(0, 3).map((label) => {
              const c = getLabelColor(label);
              return (
                <span
                  key={label}
                  className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${c.bg} ${c.text} ${c.border}`}
                >
                  {label}
                </span>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-100 pt-2.5">
          <div className="flex items-center gap-2.5 text-[11px] font-medium text-zinc-400">
            {task.comments > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare aria-hidden="true" className="size-3.5" />
                <span className="font-mono tabular-nums">{task.comments}</span>
              </span>
            )}
            {task.files > 0 && (
              <span className="inline-flex items-center gap-1">
                <Paperclip aria-hidden="true" className="size-3.5" />
                <span className="font-mono tabular-nums">{task.files}</span>
              </span>
            )}
            {task.dueDate && (
              <span className="inline-flex items-center gap-1">
                <Calendar aria-hidden="true" className="size-3.5" />
                {new Date(task.dueDate).toLocaleDateString([], {
                  month: "short",
                  day: "numeric",
                })}
              </span>
            )}
          </div>

          {task.assignee ? (
            task.assignee.avatarUrl ? (
              <img
                src={task.assignee.avatarUrl}
                alt={displayName}
                className="size-5 shrink-0 rounded-full border border-white object-cover ring-1 ring-zinc-200"
              />
            ) : (
              <div
                title={displayName}
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[9px] font-semibold text-white ring-1 ring-white"
              >
                {initials}
              </div>
            )
          ) : (
            <div
              title="Unassigned"
              className="flex size-5 shrink-0 items-center justify-center rounded-full border border-dashed border-zinc-300 text-zinc-400"
            >
              <UserRound className="size-3" />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
