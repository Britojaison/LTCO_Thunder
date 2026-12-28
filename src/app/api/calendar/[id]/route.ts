import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import { deleteCalendarItem, updateCalendarItem } from "@/lib/services/calendar";

function errorResponse(err: unknown) {
  if (err instanceof ServiceError) {
    const status =
      err.code === "unauthorized"
        ? 401
        : err.code === "forbidden"
          ? 403
          : err.code === "not_found"
            ? 404
            : err.code === "validation"
              ? 400
              : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
  return NextResponse.json({ error: "Calendar request failed." }, { status: 500 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    await updateCalendarItem(db, workspace.id, user.id, id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const { id } = await context.params;
    await deleteCalendarItem(db, workspace.id, user.id, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
