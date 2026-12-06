"use server";

import { prisma } from "@/lib/prisma";
import { getSessionUserId } from "@/lib/auth/session-user";
import { createNotification } from "@/app/actions/notifications";
import { logActivity } from "@/app/actions/activity";
import { isTeamAdmin, toMemberProfiles } from "@/lib/roles";
import {
  isUniqueViolation,
  normalizeColumn,
  normalizeLabels,
  normalizePriority,
  normalizeText,
  normalizeTitle,
} from "@/lib/validation";
import { revalidatePath } from "next/cache";

async function verifyProjectAccess(projectId: string): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new Error("You must be logged in to perform this action.");
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { teamId: true },
  });
  if (!project) {
    throw new Error("Project not found.");
  }

  // Projects must belong to a workspace. Teamless projects are not readable or
  // writable by anyone — this closes the old fail-open path.
  if (!project.teamId) {
    throw new Error("You do not have access to this project.");
  }

  const isMember = await prisma.team.findFirst({
    where: { id: project.teamId, members: { some: { userId } } },
    select: { id: true },
  });
  if (!isMember) {
    throw new Error("You do not have access to this project.");
  }
  return userId;
}

/** Requires the caller to be an owner or admin of the project's workspace. */
async function verifyProjectAdmin(projectId: string): Promise<string> {
  const userId = await verifyProjectAccess(projectId);

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { teamId: true },
  });
  if (!project?.teamId) {
    throw new Error("Only workspace owners and admins can do this.");
  }

  const team = await prisma.team.findUnique({
    where: { id: project.teamId },
    select: { creatorId: true },
  });
  if (team?.creatorId === userId) return userId;

  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: project.teamId, userId } },
    select: { role: true },
  });
  if (!isTeamAdmin(membership?.role)) {
    throw new Error("Only workspace owners and admins can delete projects.");
  }
  return userId;
}

async function verifyTaskAccess(taskId: string): Promise<string> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { projectId: true },
  });
  if (!task) {
    throw new Error("Task not found.");
  }
  return verifyProjectAccess(task.projectId);
}

export async function getTasks(projectId: string) {
  await verifyProjectAccess(projectId);
  return prisma.task.findMany({
    where: { projectId },
    include: {
      assignee: true,
      dependencies: {
        select: { id: true, title: true, column: true, priority: true },
      },
      blockedTasks: {
        select: { id: true, title: true, column: true, priority: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function updateTaskColumn(taskId: string, column: string) {
  await verifyTaskAccess(taskId);
  // Snapshot previous column for activity meta
  const previous = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      column: true,
      title: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });

  const updated = await prisma.task.update({
    where: { id: taskId },
    data: { column },
  });

  // Fire-and-forget — never awaited to keep the hot path fast
  void logActivity({
    action: "task_moved",
    projectId: previous?.projectId,
    projectName: previous?.project?.name,
    taskId,
    taskTitle: previous?.title,
    meta: { from: previous?.column, to: column },
  });

  return updated;
}

export async function createTask(
  projectId: string,
  title: string,
  column: string = "todo",
  priority: string = "medium",
  dueDate: Date | null = null,
) {
  const userId = await verifyProjectAccess(projectId);

  const safeTitle = normalizeTitle(title);
  if (!safeTitle) {
    throw new Error("Task title is required.");
  }
  const safeColumn = normalizeColumn(column);
  const safePriority = normalizePriority(priority);

  const count = await prisma.task.count({ where: { projectId } });

  // Allocate the next display id by attempting the insert and retrying on a
  // unique-key collision. Concurrent creates can compute the same candidate,
  // and the primary key is the final arbiter.
  let task: Awaited<ReturnType<typeof prisma.task.create>> | null = null;
  for (let attempt = 0; attempt < 50 && !task; attempt++) {
    const displayId = `VTX-${100 + count + 1 + attempt}`;
    try {
      task = await prisma.task.create({
        data: {
          id: displayId,
          title: safeTitle,
          column: safeColumn,
          priority: safePriority,
          dueDate,
          projectId,
          creatorId: userId,
        },
      });
    } catch (err: unknown) {
      if (!isUniqueViolation(err)) throw err;
    }
  }

  if (!task) {
    throw new Error("Could not allocate a task id. Please try again.");
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { name: true },
  });

  void logActivity({
    action: "task_created",
    projectId,
    projectName: project?.name,
    taskId: task.id,
    taskTitle: task.title,
    meta: { column: safeColumn, priority: safePriority },
  });

  return task;
}

export async function deleteTask(taskId: string) {
  await verifyTaskAccess(taskId);
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      title: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });

  const result = await prisma.task.delete({ where: { id: taskId } });

  void logActivity({
    action: "task_deleted",
    projectId: task?.projectId,
    projectName: task?.project?.name,
    taskId,
    taskTitle: task?.title,
  });

  return result;
}

/** Returns only the profiles who are members of the team that owns the project. */
export async function getProjectMembers(projectId: string) {
  await verifyProjectAccess(projectId);
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      team: {
        select: {
          members: {
            select: {
              role: true,
              user: {
                select: { id: true, name: true, email: true, avatarUrl: true },
              },
            },
            orderBy: { user: { name: "asc" } },
          },
        },
      },
    },
  });
  return toMemberProfiles(project?.team?.members ?? []);
}

export async function updateTask(
  taskId: string,
  data: {
    title?: string;
    assigneeId?: string | null;
    column?: string;
    priority?: string;
    dueDate?: Date | null;
    labels?: string[];
  },
) {
  await verifyTaskAccess(taskId);
  const current = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      assigneeId: true,
      title: true,
      column: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });

  // Counter fields (comments/files) are maintained by their own actions, so a
  // client can no longer set them directly. Enum-like and free-text fields are
  // validated server-side.
  if (data.title !== undefined && !normalizeTitle(data.title)) {
    throw new Error("Task title is required.");
  }

  const safeData: typeof data = {
    ...data,
    ...(data.title !== undefined && { title: normalizeTitle(data.title) }),
    ...(data.column !== undefined && { column: normalizeColumn(data.column) }),
    ...(data.priority !== undefined && {
      priority: normalizePriority(data.priority),
    }),
    ...(data.labels !== undefined && { labels: normalizeLabels(data.labels) }),
  };

  if (safeData.assigneeId && safeData.assigneeId !== current?.assigneeId) {
    const actorId = await getSessionUserId();
    const actor = actorId
      ? await prisma.profile.findUnique({
          where: { id: actorId },
          select: { name: true },
        })
      : null;

    await createNotification(
      safeData.assigneeId,
      "task_assigned",
      `${actor?.name ?? "Someone"} assigned you to "${current?.title}"`,
      "/home",
    );

    void logActivity({
      action: "task_assigned",
      projectId: current?.projectId,
      projectName: current?.project?.name,
      taskId,
      taskTitle: current?.title,
      meta: { assigneeId: safeData.assigneeId },
    });
  }

  // Destructure relation/array fields from plain scalars
  const { assigneeId, labels, ...scalarData } = safeData;

  return prisma.task.update({
    where: { id: taskId },
    data: {
      ...scalarData,
      // Scalar array: must use { set } in updates
      ...(labels !== undefined && { labels: { set: labels } }),
      // assigneeId is a plain FK scalar — can set/null directly
      ...(assigneeId !== undefined && { assigneeId }),
    },
    include: { assignee: true },
  });
}

export async function getProjects() {
  // The caller's workspace membership is derived from the session, never from a
  // client-supplied argument. This action used to accept arbitrary team ids,
  // which let any caller read another workspace's projects.
  const userId = await getSessionUserId();
  if (!userId) return [];

  return prisma.project.findMany({
    where: { team: { members: { some: { userId } } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function createProject(
  name: string,
  summary?: string,
  productGoal?: string,
  teamId?: string,
) {
  const userId = await getSessionUserId();
  if (!userId) throw new Error("You must be logged in to create a project.");

  if (!teamId) {
    throw new Error("A project must be linked to one of your workspaces.");
  }

  // Make sure the user actually belongs to the workspace they're linking to,
  // so projects (and their tasks) can't be created outside the user's teams.
  const membership = await prisma.team.findFirst({
    where: { id: teamId, members: { some: { userId } } },
    select: { id: true },
  });
  if (!membership) {
    throw new Error("You are not a member of this workspace.");
  }

  const project = await prisma.project.create({
    data: { name, summary, productGoal, teamId },
  });

  void logActivity({
    action: "project_created",
    projectId: project.id,
    projectName: name,
    meta: { teamId },
  });

  revalidatePath("/home", "layout");
  return project;
}

export async function deleteProject(projectId: string) {
  await verifyProjectAdmin(projectId);
  return prisma.project.delete({ where: { id: projectId } });
}

export async function updateProjectWorkflow(
  projectId: string,
  workflowStateJson: string,
) {
  await verifyProjectAccess(projectId);
  return prisma.project.update({
    where: { id: projectId },
    data: { workflowState: workflowStateJson },
  });
}

export async function getProjectTeamMembers(projectId: string) {
  await verifyProjectAccess(projectId);
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      team: {
        include: {
          members: {
            select: {
              role: true,
              user: {
                select: { id: true, name: true, email: true, avatarUrl: true },
              },
            },
          },
        },
      },
    },
  });
  return toMemberProfiles(project?.team?.members ?? []);
}

export async function getTaskComments(taskId: string) {
  await verifyTaskAccess(taskId);
  return prisma.comment.findMany({
    where: { taskId },
    include: {
      author: {
        select: { id: true, name: true, email: true, avatarUrl: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function addTaskComment(taskId: string, text: string) {
  const userId = await verifyTaskAccess(taskId);

  const safeText = normalizeText(text, 5000);
  if (!safeText) {
    throw new Error("Comment cannot be empty.");
  }

  const comment = await prisma.comment.create({
    data: { text, taskId, authorId: userId },
    include: {
      author: {
        select: { id: true, name: true, email: true, avatarUrl: true },
      },
    },
  });

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      assigneeId: true,
      creatorId: true,
      title: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });
  const commenter = await prisma.profile.findUnique({
    where: { id: userId },
    select: { name: true },
  });
  const commenterName = commenter?.name ?? "Someone";

  // Notify assignee + creator (excluding self)
  const toNotify = new Set(
    [task?.assigneeId, task?.creatorId].filter(Boolean) as string[],
  );
  toNotify.delete(userId);
  for (const recipientId of toNotify) {
    await createNotification(
      recipientId,
      "task_comment",
      `${commenterName} commented on "${task?.title}"`,
      "/home",
    );
  }

  await prisma.task.update({
    where: { id: taskId },
    data: { comments: { increment: 1 } },
  });

  void logActivity({
    action: "comment_added",
    projectId: task?.projectId,
    projectName: task?.project?.name,
    taskId,
    taskTitle: task?.title,
  });

  revalidatePath("/home");
  return comment;
}

export async function getTaskAttachments(taskId: string) {
  await verifyTaskAccess(taskId);
  return prisma.attachment.findMany({
    where: { taskId },
    include: {
      user: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function addTaskAttachment(
  taskId: string,
  fileName: string,
  fileUrl: string,
  fileSize: number,
) {
  const userId = await verifyTaskAccess(taskId);

  // Only files created through our upload route may be attached, and only the
  // uploader can attach their own object. This prevents pointing an attachment
  // at arbitrary URLs (tracking pixels, external redirects) or at another
  // user's file.
  const FILE_URL_PREFIX = "/api/files/";
  if (!fileUrl.startsWith(FILE_URL_PREFIX)) {
    throw new Error("Invalid attachment URL.");
  }

  const stored = await prisma.fileObject.findFirst({
    where: { id: fileUrl.slice(FILE_URL_PREFIX.length), ownerId: userId },
    select: { fileName: true, size: true },
  });
  if (!stored) {
    throw new Error("File not found. Please upload it again.");
  }

  const attachment = await prisma.attachment.create({
    data: {
      fileName: stored.fileName || fileName,
      fileUrl,
      fileSize: stored.size || fileSize,
      taskId,
      userId,
    },
    include: {
      user: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  });

  await prisma.task.update({
    where: { id: taskId },
    data: { files: { increment: 1 } },
  });

  revalidatePath("/home");
  return attachment;
}

export async function deleteTaskComment(commentId: string) {
  const userId = await getSessionUserId();
  if (!userId) throw new Error("You must be logged in to delete comments.");

  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { authorId: true, taskId: true },
  });
  if (!comment) throw new Error("Comment not found.");
  if (comment.authorId !== userId)
    throw new Error("You can only delete your own comments.");

  await verifyTaskAccess(comment.taskId);

  await prisma.comment.delete({ where: { id: commentId } });
  await prisma.task.update({
    where: { id: comment.taskId },
    data: { comments: { decrement: 1 } },
  });

  revalidatePath("/home");
  return { success: true };
}

export async function deleteTaskAttachment(attachmentId: string) {
  const userId = await getSessionUserId();
  if (!userId) throw new Error("You must be logged in to delete attachments.");

  const attachment = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: { userId: true, taskId: true, fileUrl: true },
  });
  if (!attachment) throw new Error("Attachment not found.");
  if (attachment.userId !== userId)
    throw new Error("You can only delete your own attachments.");

  await verifyTaskAccess(attachment.taskId);

  await prisma.attachment.delete({ where: { id: attachmentId } });
  await prisma.task.update({
    where: { id: attachment.taskId },
    data: { files: { decrement: 1 } },
  });

  // Remove the stored bytes once no attachment references them.
  const FILE_URL_PREFIX = "/api/files/";
  if (attachment.fileUrl.startsWith(FILE_URL_PREFIX)) {
    const stillReferenced = await prisma.attachment.count({
      where: { fileUrl: attachment.fileUrl },
    });
    if (stillReferenced === 0) {
      await prisma.fileObject.deleteMany({
        where: {
          id: attachment.fileUrl.slice(FILE_URL_PREFIX.length),
          ownerId: userId,
        },
      });
    }
  }

  revalidatePath("/home");
  return { success: true };
}

async function wouldCreateCycle(
  taskId: string,
  dependencyId: string,
): Promise<boolean> {
  // A cycle exists if `dependencyId` already depends (transitively) on `taskId`,
  // i.e. adding `taskId -> dependencyId` would close a loop.
  const visited = new Set<string>();
  const stack = [dependencyId];
  while (stack.length > 0) {
    const currentId = stack.pop() as string;
    if (currentId === taskId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const node = await prisma.task.findUnique({
      where: { id: currentId },
      select: { dependencies: { select: { id: true } } },
    });
    for (const dep of node?.dependencies ?? []) stack.push(dep.id);
  }
  return false;
}

export async function addTaskDependency(taskId: string, dependencyId: string) {
  if (taskId === dependencyId)
    throw new Error("A task cannot depend on itself.");
  await verifyTaskAccess(taskId);
  await verifyTaskAccess(dependencyId);
  if (await wouldCreateCycle(taskId, dependencyId)) {
    throw new Error("That would create a circular dependency.");
  }
  const updated = await prisma.task.update({
    where: { id: taskId },
    data: { dependencies: { connect: { id: dependencyId } } },
    include: { dependencies: true },
  });
  try {
    revalidatePath("/home");
  } catch {
    /* outside Next context */
  }
  return updated;
}

export async function removeTaskDependency(
  taskId: string,
  dependencyId: string,
) {
  await verifyTaskAccess(taskId);
  await verifyTaskAccess(dependencyId);
  const updated = await prisma.task.update({
    where: { id: taskId },
    data: { dependencies: { disconnect: { id: dependencyId } } },
    include: { dependencies: true },
  });
  try {
    revalidatePath("/home");
  } catch {
    /* outside Next context */
  }
  return updated;
}