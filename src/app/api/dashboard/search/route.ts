import { cookies } from "next/headers";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { listMyWorkspaces } from "@/lib/services/workspaces";
import { createClient } from "@/lib/supabase/server";

export type GlobalSearchResultItem = {
  id: string;
  module: "campaigns" | "influencers" | "brands" | "reels" | "reports" | "tasks";
  title: string;
  subtitle: string | null;
  href: string;
};

export async function GET(request: Request) {
  const db = await createClient();
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    return Response.json({ results: [] });
  }
  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) {
    return Response.json({ results: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  const pattern = `%${q.replace(/[%_\\]/g, "\\$&")}%`;

  const [campaignsRes, influencersRes, brandsRes, reelsRes, reportsRes, tasksRes] =
    await Promise.all([
      db
        .from("campaigns_thunder")
        .select("id, name, status")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .ilike("name", pattern)
        .limit(4),
      db
        .from("influencers_thunder")
        .select("id, name, handle")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .or(`name.ilike.${pattern},handle.ilike.${pattern}`)
        .limit(4),
      db
        .from("brands_thunder")
        .select("id, name, category")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .ilike("name", pattern)
        .limit(3),
      db
        .from("posts_thunder")
        .select("id, url, caption, deal_id")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .or(`url.ilike.${pattern},caption.ilike.${pattern}`)
        .limit(3),
      db
        .from("reports_thunder")
        .select("id, title, campaign_id")
        .eq("workspace_id", workspace.id)
        .is("deleted_at", null)
        .ilike("title", pattern)
        .limit(3),
      db
        .from("calendar_items_thunder")
        .select("id, title, item_type, due_date")
        .eq("workspace_id", workspace.id)
        .ilike("title", pattern)
        .limit(3),
    ]);

  const results: GlobalSearchResultItem[] = [];

  for (const c of campaignsRes.data ?? []) {
    results.push({
      id: `camp-${c.id}`,
      module: "campaigns",
      title: c.name,
      subtitle: `Campaign · ${c.status}`,
      href: `/campaigns/${c.id}`,
    });
  }

  for (const inf of influencersRes.data ?? []) {
    results.push({
      id: `inf-${inf.id}`,
      module: "influencers",
      title: inf.name,
      subtitle: inf.handle ? `@${inf.handle}` : "Influencer",
      href: `/influencers/${inf.id}`,
    });
  }

  for (const b of brandsRes.data ?? []) {
    results.push({
      id: `brand-${b.id}`,
      module: "brands",
      title: b.name,
      subtitle: b.category || "Brand",
      href: `/brands/${b.id}`,
    });
  }

  for (const r of reelsRes.data ?? []) {
    results.push({
      id: `reel-${r.id}`,
      module: "reels",
      title: r.caption?.trim() || r.url,
      subtitle: "Reel",
      href: "/reels",
    });
  }

  for (const rep of reportsRes.data ?? []) {
    results.push({
      id: `rep-${rep.id}`,
      module: "reports",
      title: rep.title || "Client Report",
      subtitle: "Client Report",
      href: rep.campaign_id ? `/campaigns/${rep.campaign_id}/report` : "/reports",
    });
  }

  for (const t of tasksRes.data ?? []) {
    results.push({
      id: `task-${t.id}`,
      module: "tasks",
      title: t.title,
      subtitle: t.due_date ? `Due ${t.due_date}` : "Task / Reminder",
      href: "/calendar",
    });
  }

  return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
}
