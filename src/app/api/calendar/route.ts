import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import {
  createCalendarItem,
  loadCalendarData,
  updateDealPaymentDeadline,
} from "@/lib/services/calendar";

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

export async function GET(request: NextRequest) {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const month = request.nextUrl.searchParams.get("month") ?? undefined;
    const data = await loadCalendarData(db, workspace.id, user.id, month);
    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { db, user, workspace } = await requireWorkspaceForApi();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.category === "payment_deadline") {
      await updateDealPaymentDeadline(db, workspace.id, user.id, {
        deal_id: body.deal_id,
        payment_due_date: body.due_date ?? body.payment_due_date,
      });
      return NextResponse.json({ ok: true, updatedDeal: true });
    }

    const id = await createCalendarItem(db, workspace.id, user.id, body);
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
