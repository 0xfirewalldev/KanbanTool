"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Layers, LayoutGrid, Network, Plus, Trash2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  getTasks,
  updateTaskColumn,
  createTask,
  getProjectMembers,
  createProject,
  deleteProject,
} from "@/app/actions/tasks";
import { useToast } from "@/components/ui/toast";
import DependencyGraph from "./DependencyGraph";
import { useAuthPrompt } from "@/lib/contexts/AuthPromptContext";

import KanbanColumn from "./kanban/KanbanColumn";
import FilterBar from "./kanban/FilterBar";
import TaskCreateModal from "./kanban/TaskCreateModal";
import ProjectCreateModal from "./kanban/ProjectCreateModal";
import TaskDetailModal from "./kanban/TaskDetailModal";

import {
  type Task,
  type ColumnId,
  type Profile,
  type CurrentUser,
  type Project,
  COLUMNS,
} from "@/lib/types/kanban";

// ─── Props ────────────────────────────────────────────────────────────────────

interface KanbanBoardProps {
  projects?: Project[];
  lockedProjectId?: string;
  currentUser?: CurrentUser | null;
  userTeams?: Array<{ id: string; name: string }>;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function KanbanBoard({
  projects = [],
  lockedProjectId,
  currentUser = null,
  userTeams = [],
}: KanbanBoardProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { showAuthPrompt } = useAuthPrompt();

  // ── Project state ──────────────────────────────────────────────────────────
  const [projectsList, setProjectsList] = useState<Project[]>(projects);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    lockedProjectId ?? projects[0]?.id ?? "",
  );
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);

  // ── Task / profile state ───────────────────────────────────────────────────
  const [tasks, setTasks] = useState<Task[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);

  // ── Sync states on prop/state changes in render phase ──────────────────────
  const [prevLockedProjectId, setPrevLockedProjectId] = useState(lockedProjectId);
  if (lockedProjectId !== prevLockedProjectId) {
    setPrevLockedProjectId(lockedProjectId);
    if (lockedProjectId) {
      setSelectedProjectId(lockedProjectId);
    }
  }

  const [prevSelectedProjectId, setPrevSelectedProjectId] = useState(selectedProjectId);
  if (selectedProjectId !== prevSelectedProjectId) {
    setPrevSelectedProjectId(selectedProjectId);
    setTasks([]);
  }

  // ── Filter state ───────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPriority, setFilterPriority] = useState("");
  const [filterAssigneeId, setFilterAssigneeId] = useState("");
  const [filterLabels, setFilterLabels] = useState<string[]>([]);

  // ── View mode ──────────────────────────────────────────────────────────────
  const [viewMode, setViewMode] = useState<"board" | "graph">("board");

  // ── Modal state ────────────────────────────────────────────────────────────
  const [createColumn, setCreateColumn] = useState<ColumnId | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  // ── DnD sensors ───────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor),
  );

  // ── Sync locked project (handled in render sync) ───────────────────────────

  // ── Fetch tasks + profiles when project changes ────────────────────────────
  const refreshTasks = () => {
    if (!selectedProjectId) {
      setTasks([]);
      return;
    }
    getTasks(selectedProjectId).then((data) =>
      setTasks(
        data.map((t) => ({
          id: t.id,
          title: t.title,
          column: t.column as ColumnId,
          comments: t.comments,
          files: t.files,
          priority: t.priority || "medium",
          dueDate: t.dueDate,
          labels: t.labels ?? [],
          assignee: t.assignee,
          dependencies: t.dependencies,
          blockedTasks: t.blockedTasks,
        })),
      ),
    );
  };

  useEffect(() => {
    if (!selectedProjectId) {
      return;
    }
    let active = true;

    getTasks(selectedProjectId).then((data) => {
      if (!active) return;
      setTasks(
        data.map((t) => ({
          id: t.id,
          title: t.title,
          column: t.column as ColumnId,
          comments: t.comments,
          files: t.files,
          priority: t.priority || "medium",
          dueDate: t.dueDate,
          labels: t.labels ?? [],
          assignee: t.assignee,
          dependencies: t.dependencies,
          blockedTasks: t.blockedTasks,
        })),
      );
    });

    getProjectMembers(selectedProjectId).then((data) => {
      if (active) setProfiles(data as Profile[]);
    });

    return () => {
      active = false;
    };
  }, [selectedProjectId]);

  // ── Filtered + grouped tasks ───────────────────────────────────────────────
  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const assigneeName =
          task.assignee?.name || task.assignee?.email?.split("@")[0] || "";
        if (
          !task.title.toLowerCase().includes(q) &&
          !task.id.toLowerCase().includes(q) &&
          !task.priority?.toLowerCase().includes(q) &&
          !assigneeName.toLowerCase().includes(q) &&
          !task.labels?.some((l) => l.toLowerCase().includes(q))
        )
          return false;
      }
      if (filterPriority && task.priority !== filterPriority) return false;
      if (filterAssigneeId) {
        if (filterAssigneeId === "__unassigned__") {
          if (task.assignee) return false;
        } else if (task.assignee?.id !== filterAssigneeId) return false;
      }
      if (
        filterLabels.length > 0 &&
        !filterLabels.every((fl) => task.labels?.includes(fl))
      )
        return false;
      return true;
    });
  }, [tasks, searchQuery, filterPriority, filterAssigneeId, filterLabels]);

  const tasksByColumn = useMemo(
    () =>
      COLUMNS.reduce<Record<ColumnId, Task[]>>(
        (acc, col) => {
          acc[col.id] = filteredTasks.filter((t) => t.column === col.id);
          return acc;
        },
        { backlog: [], todo: [], "in-progress": [], review: [], completed: [] },
      ),
    [filteredTasks],
  );

  const activeProject = projectsList.find((p) => p.id === selectedProjectId);

  // ── Drag & drop — optimistic with typed revert ─────────────────────────────
  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;

    const nextColumn = over.id as ColumnId;
    if (!COLUMNS.some((col) => col.id === nextColumn)) return;

    const previousTasks = tasks; // snapshot for revert

    // Optimistic update — instant UI feedback
    setTasks((curr) =>
      curr.map((t) => (t.id === active.id ? { ...t, column: nextColumn } : t)),
    );

    try {
      await updateTaskColumn(active.id as string, nextColumn);
      const movedTask = previousTasks.find((t) => t.id === active.id);
      toast({
        title: "Task Moved",
        message: `"${movedTask?.title ?? "Task"}" moved to ${nextColumn}.`,
        type: "success",
      });
    } catch (err) {
      // Hard revert to pre-drag snapshot — no flash
      setTasks(previousTasks);
      toast({
        title: "Move Failed",
        message: "Failed to update task position.",
        type: "error",
      });
    }
  }

  // ── Task CRUD handlers ─────────────────────────────────────────────────────
  async function handleCreateTask(data: {
    title: string;
    priority: string;
    dueDate: Date | null;
  }) {
    if (!createColumn) return;
    try {
      const newTask = await createTask(
        selectedProjectId,
        data.title,
        createColumn,
        data.priority,
        data.dueDate,
      );
      setTasks((curr) => [
        ...curr,
        {
          id: newTask.id,
          title: newTask.title,
          column: newTask.column as ColumnId,
          comments: newTask.comments,
          files: newTask.files,
          priority: newTask.priority,
          dueDate: newTask.dueDate,
          labels: [],
          assignee: null,
        },
      ]);
      setCreateColumn(null);
      toast({
        title: "Task Created",
        message: `"${newTask.title}" added.`,
        type: "success",
      });
    } catch (err) {
      // Surface the server error instead of an unhandled rejection.
      toast({
        title: "Could Not Create Task",
        message:
          err instanceof Error ? err.message : "Please try again in a moment.",
        type: "error",
      });
    }
  }

  function handleTaskUpdated(updated: Task) {
    setTasks((curr) => curr.map((t) => (t.id === updated.id ? updated : t)));
    setSelectedTask((prev) => (prev?.id === updated.id ? updated : prev));
  }

  function handleTaskDeleted(taskId: string) {
    setTasks((curr) => curr.filter((t) => t.id !== taskId));
    setSelectedTask(null);
  }

  // ── Project CRUD ───────────────────────────────────────────────────────────
  async function handleCreateProject(data: {
    name: string;
    summary: string;
    goal: string;
    teamId: string;
  }) {
    try {
      const created = await createProject(
        data.name,
        data.summary,
        data.goal,
        data.teamId || undefined,
      );
      setProjectsList((prev) => [...prev, created]);
      setSelectedProjectId(created.id);
      setIsProjectModalOpen(false);
      toast({
        title: "Project Created",
        message: `"${created.name}" is ready.`,
        type: "success",
      });
      router.refresh();
    } catch (err) {
      toast({
        title: "Could Not Create Project",
        message:
          err instanceof Error ? err.message : "Please try again in a moment.",
        type: "error",
      });
    }
  }

  async function handleDeleteProject() {
    if (!selectedProjectId) return;
    const project = projectsList.find((p) => p.id === selectedProjectId);
    if (!project) return;
    if (!confirm(`Delete "${project.name}"? This also deletes all its tasks.`))
      return;

    try {
      await deleteProject(selectedProjectId);
      const updated = projectsList.filter((p) => p.id !== selectedProjectId);
      setProjectsList(updated);
      setSelectedProjectId(updated[0]?.id ?? "");
      toast({
        title: "Project Deleted",
        message: "Project removed successfully.",
        type: "success",
      });
      router.refresh();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Could not delete project.";
      toast({ title: "Deletion Failed", message: msg, type: "error" });
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <section aria-label="Project kanban board" className="w-full">
      {/* ── Header bar ────────────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-col gap-4 border-b border-zinc-200/70 pb-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex flex-col gap-2.5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Project board
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-zinc-950">
              {activeProject?.name ?? "Select a project"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              {activeProject
                ? `${filteredTasks.length} of ${tasks.length} tasks shown`
                : "Create a project to start planning work"}
            </p>
          </div>
          <div className="inline-flex self-start items-center gap-1 rounded-lg bg-zinc-100 p-1 ring-1 ring-zinc-200/60">
            {(
              [
                { id: "board", label: "Board", icon: LayoutGrid },
                { id: "graph", label: "Dependencies", icon: Network },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setViewMode(mode.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  viewMode === mode.id
                    ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(16,16,24,0.08)]"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                <mode.icon className="size-3.5" />
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Action and Filter Controls Group Container */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 lg:w-auto lg:justify-end">
          {/* Filters Context — aligns inline fields explicitly */}
          {viewMode === "board" && (
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
              <FilterBar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filterPriority={filterPriority}
                onPriorityChange={setFilterPriority}
                filterAssigneeId={filterAssigneeId}
                onAssigneeChange={setFilterAssigneeId}
                filterLabels={filterLabels}
                onLabelsChange={setFilterLabels}
                profiles={profiles}
                tasks={tasks}
              />
            </div>
          )}

          {/* Project actions context segment */}
          {!lockedProjectId && (
            <div className="flex items-center gap-2 border-l border-zinc-200 pl-1 lg:border-l lg:pl-3">
              {projectsList.length > 0 ? (
                <>
                  {/* The Radix trigger is a button with its own aria-label, so a
                      <label htmlFor> would point at no form control. */}
                  <Select
                    value={selectedProjectId}
                    onValueChange={setSelectedProjectId}
                    aria-label="Active project"
                  >
                    <SelectTrigger className="h-8 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 focus:border-zinc-950 focus:outline-hidden transition-all shadow-sm cursor-pointer text-left">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {projectsList.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        showAuthPrompt();
                      } else {
                        setIsProjectModalOpen(true);
                      }
                    }}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-ink"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New project
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        showAuthPrompt();
                      } else {
                        handleDeleteProject();
                      }
                    }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:text-red-600 hover:bg-red-50 transition-colors shadow-2xs cursor-pointer"
                    aria-label="Delete active project"
                    title="Delete active project"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-500 italic">
                    No projects available
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        showAuthPrompt();
                      } else {
                        setIsProjectModalOpen(true);
                      }
                    }}
                    className="flex h-8 items-center gap-1 px-3 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create Project
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Board / Graph / Empty Workspaces ────────────────────────────────── */}
      {projectsList.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300/80 bg-white/60 px-4 py-16 text-center">
          <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/10">
            <Layers className="size-5" />
          </span>
          <h3 className="text-sm font-semibold text-zinc-900">
            No projects yet
          </h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
            Create your first project to start planning tasks and tracking work
            with your team.
          </p>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                showAuthPrompt();
              } else {
                setIsProjectModalOpen(true);
              }
            }}
            className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Create project
          </button>
        </div>
      ) : viewMode === "board" ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragEnd={handleDragEnd}
        >
          <div className="overflow-x-auto pb-4 scrollbar-thin">
            <div className="flex gap-3">
              {COLUMNS.map((column) => (
                <div key={column.id} className="w-[280px] shrink-0">
                  <KanbanColumn
                    column={column}
                    tasks={tasksByColumn[column.id]}
                    onAddTask={() => {
                      if (!currentUser) {
                        showAuthPrompt();
                      } else {
                        setCreateColumn(column.id);
                      }
                    }}
                    onTaskClick={setSelectedTask}
                  />
                </div>
              ))}
            </div>
          </div>
        </DndContext>
      ) : (
        <div className="w-full">
          <DependencyGraph
            tasks={tasks}
            onRefresh={refreshTasks}
          />
        </div>
      )}

      {/* ── Modals ────────────────────────────────────────────────────────── */}
      {createColumn && (
        <TaskCreateModal
          column={createColumn}
          onClose={() => setCreateColumn(null)}
          onSubmit={handleCreateTask}
        />
      )}

      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          tasks={tasks}
          profiles={profiles}
          currentUser={currentUser}
          onClose={() => setSelectedTask(null)}
          onTaskUpdated={handleTaskUpdated}
 
          onTaskDeleted={handleTaskDeleted}
        />
      )}

      {isProjectModalOpen && (
        <ProjectCreateModal
          userTeams={userTeams}
          onClose={() => setIsProjectModalOpen(false)}
          onSubmit={handleCreateProject}
        />
      )}
    </section>
  );
}