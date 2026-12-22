import { after } from "next/server";
import { requireWorkspaceForApi } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import {
  createDiscoveryJob,
  listRecentDiscoveryJobs,
  processDiscoveryJob,
} from "@/lib/services/discovery-jobs";

function authErrorResponse(error: unknown) {
  if (error instanceof ServiceError && error.code === "unauthorized") {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof ServiceError && error.code === "forbidden") {
    return Response.json({ error: error.message }, { status: 403 });
  }
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

export async function GET() {
  let auth: Awaited<ReturnType<typeof requireWorkspaceForApi>>;
  try {
    auth = await requireWorkspaceForApi();
  } catch (error) {
    return authErrorResponse(error);
  }

  try {
    const jobs = await listRecentDiscoveryJobs(auth.db, auth.workspace.id, 10);
    return Response.json({ jobs });
  } catch (error) {
    const status = error instanceof ServiceError && error.code === "validation" ? 400 : 500;
    const message = error instanceof ServiceError ? error.message : "Failed to load discovery jobs.";
    return Response.json({ error: message }, { status });
  }
}

export async function POST(request: Request) {
  let auth: Awaited<ReturnType<typeof requireWorkspaceForApi>>;
  try {
    auth = await requireWorkspaceForApi();
  } catch (error) {
    return authErrorResponse(error);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  try {
    const job = await createDiscoveryJob(auth.db, auth.workspace.id, auth.user.id, body);
    after(async () => {
      await processDiscoveryJob(auth.db, auth.workspace.id, job.id, body);
    });
    return Response.json({ job }, { status: 202 });
  } catch (error) {
    const status = error instanceof ServiceError && error.code === "validation" ? 400 : 500;
    const message = error instanceof ServiceError ? error.message : "Failed to create discovery job.";
    return Response.json({ error: message }, { status });
  }
}
