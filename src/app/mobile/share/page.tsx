import { Suspense } from "react";
import { redirect } from "next/navigation";
import { MobileLoadingBoundary } from "@/components/mobile/mobile-loader";
import { requireUser, requireWorkspace } from "@/lib/auth";
import { processMobileSharePayload } from "@/lib/mobile/bot/share";
import { loadMobileBotSession, saveMobileBotSession } from "@/lib/services/mobile-bot";

export const metadata = { title: "Sharing to Thunder Bot..." };

export default function MobileSharePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <MobileLoadingBoundary label="Opening Thunder Bot...">
      <Suspense fallback={null}>
        <MobileShareHandler searchParams={searchParams} />
      </Suspense>
    </MobileLoadingBoundary>
  );
}

async function MobileShareHandler({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const pick = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const url = pick("url");
  const text = pick("text");
  const title = pick("title");

  const qs = new URLSearchParams();
  if (url) qs.set("url", url);
  if (text) qs.set("text", text);
  if (title) qs.set("title", title);
  const returnTo = `/mobile/share${qs.toString() ? `?${qs.toString()}` : ""}`;

  await requireUser(returnTo);
  const { db, user, workspace, workspaces } = await requireWorkspace();

  const { session } = await loadMobileBotSession(
    db,
    workspace.id,
    user.id,
    user.name ?? "",
    user.email,
  );

  const result = await processMobileSharePayload(
    db,
    workspace.id,
    user.id,
    {
      userName: user.name ?? user.email ?? "there",
      activeWorkspace: { id: workspace.id, name: workspace.name },
      workspaces: workspaces.map((w) => ({ id: w.id, name: w.name })),
    },
    session,
    { url, text, title },
  );

  if (result.handled) {
    await saveMobileBotSession(db, workspace.id, user.id, result.session);
  }

  redirect("/mobile/bot");
  return null;
}
