import { requireWorkspace } from "@/lib/auth";
import { ProfileMenu } from "./profile-menu";

export async function WorkspaceSwitcher() {
  const { workspace, workspaces, user } = await requireWorkspace();

  return (
    <ProfileMenu
      userName={user.name}
      userEmail={user.email}
      workspaceId={workspace.id}
      workspaceName={workspace.name}
      workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
    />
  );
}
