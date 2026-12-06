import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth/session-user";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function notFound() {
  return NextResponse.json({ error: "File not found." }, { status: 404 });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json(
      { error: "You must be signed in to view files." },
      { status: 401 },
    );
  }

  const { id } = await params;

  const file = await prisma.fileObject.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      fileName: true,
      mimeType: true,
      size: true,
      data: true,
    },
  });

  if (!file) return notFound();

  if (file.ownerId !== userId) {
    // Someone else's upload: allow only if it is attached to a task in a
    // workspace the caller belongs to.
    const attachment = await prisma.attachment.findFirst({
      where: { fileUrl: `/api/files/${id}` },
      select: {
        task: { select: { project: { select: { teamId: true } } } },
      },
    });

    const teamId = attachment?.task.project.teamId;
    if (!teamId) return notFound();

    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
      select: { id: true },
    });
    if (!membership) {
      return NextResponse.json(
        { error: "You do not have access to this file." },
        { status: 403 },
      );
    }
  }

  const bytes = new Uint8Array(file.data);

  return new NextResponse(bytes, {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
