import { NextResponse } from "next/server";
import { ServiceError } from "@/lib/services/errors";
import { ImportParseError } from "@/lib/import/parser";
import { GoogleSheetError } from "@/lib/import/google-sheets";

export function apiErrorResponse(err: unknown) {
  if (err instanceof ServiceError) {
    const status =
      err.code === "validation" ? 400
        : err.code === "unauthorized" ? 401
        : err.code === "forbidden" ? 403
        : err.code === "not_found" ? 404
        : 500;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }
  if (err instanceof ImportParseError) {
    return NextResponse.json({ error: err.message, code: "parse_error" }, { status: 400 });
  }
  if (err instanceof GoogleSheetError) {
    const status = err.code === "private_or_auth_required" ? 403 : err.code === "invalid_url" ? 400 : 502;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }
  console.error("[import-api] Unhandled error:", err);
  const message =
    err instanceof Error && err.message && !/postgres|supabase|pgrst|sql|relation|schema/i.test(err.message)
      ? err.message
      : "Could not process the import request. Please verify the file format and try again.";
  return NextResponse.json({ error: message, code: "internal_error" }, { status: 500 });
}
