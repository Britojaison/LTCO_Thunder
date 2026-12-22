import { requireWorkspaceForApi } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import { getDiscoveryJobWithProfiles } from "@/lib/services/discovery-jobs";

function authErrorResponse(error: unknown) {
  if (error instanceof ServiceError && error.code === "unauthorized") {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof ServiceError && error.code === "forbidden") {
    return Response.json({ error: error.message }, { status: 403 });
  }
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  let auth: Awaited<ReturnType<typeof requireWorkspaceForApi>>;
  try {
    auth = await requireWorkspaceForApi();
  } catch (error) {
    return authErrorResponse(error);
  }

  const { jobId } = await context.params;

  try {
    const result = await getDiscoveryJobWithProfiles(auth.db, auth.workspace.id, jobId);
    return Response.json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      const status = error.code === "validation" ? 400 : error.code === "not_found" ? 404 : 500;
      return Response.json({ error: error.message }, { status });
    }
    return Response.json({ error: "Failed to load discovery job." }, { status: 500 });
  }
}
