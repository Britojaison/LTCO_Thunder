import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import { createReminder, listMyReminders } from "@/lib/services/reminders";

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
  return NextResponse.json({ error: "Reminders request failed." }, { status: 500 });
}

export async function GET() {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const payload = await listMyReminders(db, workspace.id, user.id);
    return NextResponse.json(payload);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const body = await request.json().catch(() => ({}));
    const id = await createReminder(db, workspace.id, user.id, body);
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
