import { SubmitButton } from "@/components/ui/submit-button";
import { requireWorkspace } from "@/lib/auth";
import { switchWorkspace } from "./actions";

export async function WorkspaceSwitcher() {
  const { workspace, workspaces, user } = await requireWorkspace();

  return (
    <details className="relative">
      <summary aria-label="Profile and workspace" title={`${workspace.name} (${user.email})`} className="flex size-9 cursor-pointer list-none items-center justify-center rounded-full text-[#FA7929] transition-colors hover:bg-white/10 hover:text-[#FA7929] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FA7929] [&::-webkit-details-marker]:hidden">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="7.5" r="3" />
          <path d="M5.5 18.5a3.5 3.5 0 0 1 3.5-3.5h6a3.5 3.5 0 0 1 3.5 3.5v.25a1.25 1.25 0 0 1-1.25 1.25H6.75a1.25 1.25 0 0 1-1.25-1.25v-.25Z" />
        </svg>
      </summary>
      <div className="glass-card absolute right-0 top-full z-10 mt-3 w-60 space-y-3 bg-[#16151c]/95 p-4">
        <div>
          <p className="text-sm font-semibold text-zinc-100">{workspace.name}</p>
          <p className="break-all text-xs text-zinc-400">{user.email}</p>
        </div>
        {workspaces.length > 1 && (
          <form action={switchWorkspace} className="flex items-center gap-2">
            <select name="workspaceId" defaultValue={workspace.id} aria-label="Workspace" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#1f1e27] px-2 py-1.5 text-xs text-zinc-100">
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <SubmitButton className="rounded-full bg-[#FA7929] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e5681c]">Go</SubmitButton>
          </form>
        )}
      </div>
    </details>
  );
}
