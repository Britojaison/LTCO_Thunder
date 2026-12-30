"use client";

import { useState, type ReactNode } from "react";
import type { TeamEvent } from "@/lib/services/team";
import type { WorkspaceReelSyncState } from "@/lib/reels-sync-schedule";
import type { ReelAttentionSummary } from "@/lib/services/reels-sync";
import { SignOutControl } from "../sign-out-control";
import { ProfileSection } from "./profile-section";
import { ThunderBotSection } from "./thunder-bot-section";
import { TeamSection } from "./team-section";
import { BrandingForm } from "./branding-form";
import { ReelsSyncSection } from "./reels-sync-section";
import { ActivityLogSection } from "./activity-log-section";

type SettingsTabKey = "profile" | "team" | "branding" | "sync" | "activity";

const TABS: Array<{ key: SettingsTabKey; label: string }> = [
  { key: "profile", label: "My Profile" },
  { key: "team", label: "Team Members" },
  { key: "branding", label: "Agency Branding" },
  { key: "sync", label: "Reels Sync" },
  { key: "activity", label: "Activity Log" },
];

function SidebarIcon({ tab }: { tab: SettingsTabKey }): ReactNode {
  const props = {
    className: "h-[17px] w-[17px] shrink-0",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (tab) {
    case "profile":
      return (
        <svg {...props}>
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case "team":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "branding":
      return (
        <svg {...props}>
          <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
        </svg>
      );
    case "sync":
      return (
        <svg {...props}>
          <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
          <path d="M8 16H3v5" />
        </svg>
      );
    case "activity":
      return (
        <svg {...props}>
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l4 2" />
        </svg>
      );
  }
}

type Member = { user_id: string; full_name: string | null; email: string; joined_at: string };
type Invite = {
  id: string;
  email: string;
  token: string;
  created_at: string;
  expires_at: string;
  expired: boolean;
};

export function SettingsTabsClient({
  me,
  userEmail,
  myFullName,
  members,
  invites,
  history,
  siteUrl,
  branding,
  logoUrl,
  presets,
  reelSyncOverview,
}: {
  me: string;
  userEmail: string;
  myFullName: string | null;
  members: Member[];
  invites: Invite[];
  history: TeamEvent[];
  siteUrl: string;
  branding: { name: string; color: string; logo_path: string | null };
  logoUrl?: string;
  presets: string[];
  reelSyncOverview: {
    state: WorkspaceReelSyncState;
    attentionReels: ReelAttentionSummary[];
  } | null;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>("profile");

  return (
    <div className="grid w-full grid-cols-1 items-start gap-6 lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-8">
      {/* Mobile Horizontally Scrollable Tabs */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] pb-2 lg:hidden">
        <nav
          aria-label="Settings navigation"
          className="flex flex-1 items-center gap-1.5 overflow-x-auto"
        >
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[10px] px-3 py-2 text-xs transition-colors duration-150 ${
                  active
                    ? "bg-[#FFF7ED] font-semibold text-[#F97316]"
                    : "font-medium text-[#52525B] hover:bg-white/70 hover:text-[#1C1917]"
                }`}
              >
                <SidebarIcon tab={t.key} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Desktop Sticky Lightweight Sidebar */}
      <aside className="hidden lg:sticky lg:top-[104px] lg:flex lg:flex-col">
        <nav aria-label="Settings navigation" className="space-y-1">
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveTab(t.key)}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB923C] ${
                  active
                    ? "bg-[#FFF7ED] font-semibold text-[#F97316]"
                    : "font-medium text-[#52525B] hover:bg-white/80 hover:text-[#1C1917]"
                }`}
              >
                <SidebarIcon tab={t.key} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-4 border-t border-[#E5E7EB] pt-3">
          <SignOutControl variant="settings" />
        </div>
      </aside>

      {/* Active Settings Content Area */}
      <div className="min-w-0">
        {activeTab === "profile" && (
          <div className="space-y-6">
            <ProfileSection fullName={myFullName} email={userEmail} />
            <ThunderBotSection />
          </div>
        )}

        {activeTab === "team" && (
          <TeamSection
            members={members}
            invites={invites}
            me={me}
            siteUrl={siteUrl}
            agency={branding.name}
          />
        )}

        {activeTab === "branding" && (
          <BrandingForm
            name={branding.name}
            color={branding.color}
            logoUrl={logoUrl}
            presets={presets}
          />
        )}

        {activeTab === "sync" &&
          (reelSyncOverview ? (
            <ReelsSyncSection
              initialState={reelSyncOverview.state}
              initialAttentionReels={reelSyncOverview.attentionReels}
            />
          ) : (
            <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
              <h2 className="text-base font-semibold text-[#1C1917]">Reels Sync</h2>
              <p className="mt-2 text-xs text-[#78716C]">
                Adaptive Reels Sync status is currently unavailable.
              </p>
            </section>
          ))}

        {activeTab === "activity" && <ActivityLogSection history={history} />}

        {/* Mobile Log Out */}
        <div className="mt-6 border-t border-[#E5E7EB] pt-4 lg:hidden">
          <SignOutControl variant="settings" />
        </div>
      </div>
    </div>
  );
}
