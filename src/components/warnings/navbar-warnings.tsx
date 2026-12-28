import { requireWorkspace } from "@/lib/auth";
import { loadDashboardSummary } from "@/lib/services/dashboard";
import { buildNavbarWarnings } from "@/lib/warnings";
import { NavbarWarningsClient } from "./navbar-warnings-client";

export async function NavbarWarnings() {
  const { db, user, workspace } = await requireWorkspace();

  const summary = await loadDashboardSummary(
    db,
    workspace.id,
    user.id,
  ).catch(() => null);

  const warnings = summary ? buildNavbarWarnings(summary.attention) : [];
  const sessionKey = `${workspace.id}:${user.id}:${user.last_login_at ?? "session"}`;

  return <NavbarWarningsClient warnings={warnings} sessionKey={sessionKey} />;
}
