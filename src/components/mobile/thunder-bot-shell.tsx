"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { switchWorkspace } from "@/app/(app)/actions";
import { filterBotCommands } from "@/lib/mobile/bot/commands";
import {
  buildWelcomeMessage,
  formatWelcomeFirstName,
} from "@/lib/mobile/bot/engine";
import type {
  BotAction,
  BotMessage,
  BotPersistedSession,
  BotSelectionOption,
} from "@/lib/mobile/bot/types";
import { BotMessageBubble, BotTypingIndicator } from "./bot-message-bubble";
import { useMobilePwa } from "./pwa-register";

export function ThunderBotShell({
  user,
  activeWorkspace,
  workspaces,
  initialTimestamp,
  initialSession,
  initialInstallPrompt = false,
}: {
  user: { id: string; name: string | null; email: string };
  activeWorkspace: { id: string; name: string; role?: string };
  workspaces: Array<{ id: string; name: string; role?: string }>;
  initialTimestamp: string;
  initialSession?: BotPersistedSession;
  initialInstallPrompt?: boolean;
}) {
  const displayName = user.name?.trim() || user.email.split("@")[0] || "there";
  const welcomeName = formatWelcomeFirstName(user.name, user.email);

  const [currentWorkspace, setCurrentWorkspace] = useState(activeWorkspace);
  const [session, setSession] = useState<BotPersistedSession>(() =>
    initialSession ?? {
      activeWorkflow: null,
      currentState: "idle",
      pendingData: {},
      history: [],
      messages: [buildWelcomeMessage(welcomeName, initialTimestamp)],
      lastActivityAt: initialTimestamp,
    },
  );
  const messages = session.messages;
  const [input, setInput] = useState("");
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(initialInstallPrompt);
  const [isBotBusy, setIsBotBusy] = useState(false);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [isSwitchingWs, startWorkspaceSwitch] = useTransition();

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const msgSeqRef = useRef(0);
  const switchSeqRef = useRef(0);
  const { canPromptInstall, isStandalone, isIos, promptInstall } = useMobilePwa();

  const isOnline = useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => (typeof navigator !== "undefined" ? navigator.onLine : true),
    () => true,
  );

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isSwitchingWs, isBotBusy]);

  const filteredCommands = useMemo(() => {
    if (input.startsWith("/")) return filterBotCommands(input);
    return commandMenuOpen ? filterBotCommands("") : [];
  }, [input, commandMenuOpen]);

  const showCommandMenu = commandMenuOpen || input.startsWith("/");

  const sendBotTurn = async (payload: {
    kind: "text" | "action" | "selection" | "form";
    text?: string;
    value?: string;
    formValues?: Record<string, string>;
    expectedState?: BotPersistedSession["currentState"];
  }) => {
    if (isBotBusy || isSwitchingWs) return;
    if (!isOnline) {
      const nowIso = new Date().toISOString();
      msgSeqRef.current += 1;
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `bot-offline-${nowIso}-${msgSeqRef.current}`,
            sender: "bot",
            kind: "error",
            text: "You're offline. Check your internet connection.",
            timestamp: nowIso,
          },
        ],
      }));
      return;
    }

    setCommandMenuOpen(false);
    setIsBotBusy(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch("/api/mobile/bot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          ...payload,
          expectedState: payload.expectedState,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        session?: BotPersistedSession;
        error?: string;
      };
      if (!res.ok || !data.session) {
        const nowIso = new Date().toISOString();
        msgSeqRef.current += 1;
        const friendlyError =
          res.status === 401
            ? "Your session has expired. Please sign in again."
            : res.status === 429
              ? "Too many requests. Please wait a moment and try again."
              : data.error || "Couldn't complete the operation. Please try again.";
        setSession((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `bot-err-${nowIso}-${msgSeqRef.current}`,
              sender: "bot",
              kind: "error",
              text: friendlyError,
              timestamp: nowIso,
            },
          ],
        }));
        return;
      }
      setSession(data.session);
    } catch (err) {
      const nowIso = new Date().toISOString();
      msgSeqRef.current += 1;
      const isTimeout = err instanceof DOMException && err.name === "AbortError";
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `bot-net-${nowIso}-${msgSeqRef.current}`,
            sender: "bot",
            kind: "error",
            text: isTimeout
              ? "This is taking longer than expected. Please try again."
              : "You're offline. Check your internet connection.",
            timestamp: nowIso,
          },
        ],
      }));
    } finally {
      window.clearTimeout(timeoutId);
      setIsBotBusy(false);
    }
  };

  const appendUserAndRun = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setInput("");
    void sendBotTurn({ kind: "text", text: trimmed });
  };

  const handleSelectWorkspace = (workspaceId: string, workspaceName?: string) => {
    if (!isOnline) {
      const nowIso = new Date().toISOString();
      msgSeqRef.current += 1;
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `bot-offline-${nowIso}-${msgSeqRef.current}`,
            sender: "bot",
            kind: "error",
            text: "You're offline. Check your internet connection.",
            timestamp: nowIso,
          },
        ],
      }));
      return;
    }

    setWorkspaceMenuOpen(false);
    const reqSeq = ++switchSeqRef.current;
    setIsLoadingWorkspace(true);

    const form = new FormData();
    form.set("workspaceId", workspaceId);
    startWorkspaceSwitch(async () => {
      try {
        await switchWorkspace(form);
        if (switchSeqRef.current !== reqSeq) return;

        const res = await fetch(
          `/api/mobile/bot?workspaceId=${encodeURIComponent(workspaceId)}`,
          { cache: "no-store" },
        );
        if (switchSeqRef.current !== reqSeq) return;

        const data = (await res.json().catch(() => ({}))) as {
          workspaceId?: string;
          workspaceName?: string;
          session?: BotPersistedSession;
          error?: string;
        };

        if (res.ok && data.session && data.workspaceId === workspaceId) {
          setCurrentWorkspace({
            id: data.workspaceId,
            name: data.workspaceName ?? workspaceName ?? currentWorkspace.name,
          });
          setSession(data.session);
        } else {
          const nowIso = new Date().toISOString();
          msgSeqRef.current += 1;
          setSession((prev) => ({
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: `bot-ws-err-${nowIso}-${msgSeqRef.current}`,
                sender: "bot",
                kind: "error",
                text: data.error || "Could not load workspace conversation. Please try again.",
                timestamp: nowIso,
              },
            ],
          }));
        }
      } catch {
        if (switchSeqRef.current !== reqSeq) return;
        const nowIso = new Date().toISOString();
        msgSeqRef.current += 1;
        setSession((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `bot-ws-err-${nowIso}-${msgSeqRef.current}`,
              sender: "bot",
              kind: "error",
              text: "Could not switch workspace. Please try again.",
              timestamp: nowIso,
            },
          ],
        }));
      } finally {
        if (switchSeqRef.current === reqSeq) {
          setIsLoadingWorkspace(false);
        }
      }
    });
  };

  const handleAction = (action: BotAction, sourceMsg: BotMessage) => {
    if (action.command) {
      void sendBotTurn({ kind: "action", text: action.command });
    } else if (action.value) {
      void sendBotTurn({
        kind: "action",
        value: action.value,
        text: action.label,
        expectedState: sourceMsg.stepState ?? session.currentState,
      });
    }
  };

  const handleSelectOption = async (opt: BotSelectionOption, sourceMsg: BotMessage) => {
    const expectedState = sourceMsg.stepState ?? session.currentState;
    if (expectedState === "workspace_select") {
      if (isBotBusy || isSwitchingWs) return;
      if (!isOnline) {
        const nowIso = new Date().toISOString();
        msgSeqRef.current += 1;
        setSession((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `bot-offline-${nowIso}-${msgSeqRef.current}`,
              sender: "bot",
              kind: "error",
              text: "You're offline. Check your internet connection.",
              timestamp: nowIso,
            },
          ],
        }));
        return;
      }

      setIsBotBusy(true);
      let validatedOk = false;
      try {
        const res = await fetch("/api/mobile/bot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "selection",
            value: opt.value,
            text: opt.title,
            expectedState,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          session?: BotPersistedSession;
          newMessages?: BotMessage[];
          error?: string;
        };
        if (!res.ok || !data.session) {
          const nowIso = new Date().toISOString();
          msgSeqRef.current += 1;
          setSession((prev) => ({
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: `bot-err-${nowIso}-${msgSeqRef.current}`,
                sender: "bot",
                kind: "error",
                text: data.error || "Could not switch workspace. Please try again.",
                timestamp: nowIso,
              },
            ],
          }));
          return;
        }
        setSession(data.session);
        const lastBot = [...(data.newMessages ?? [])].reverse().find((m) => m.sender === "bot");
        validatedOk = lastBot?.kind !== "error" && lastBot?.kind !== "warning";
      } catch {
        const nowIso = new Date().toISOString();
        msgSeqRef.current += 1;
        setSession((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: `bot-net-${nowIso}-${msgSeqRef.current}`,
              sender: "bot",
              kind: "error",
              text: "You're offline. Check your internet connection.",
              timestamp: nowIso,
            },
          ],
        }));
        return;
      } finally {
        setIsBotBusy(false);
      }

      if (validatedOk && opt.value !== currentWorkspace.id) {
        handleSelectWorkspace(opt.value, opt.title);
      }
      return;
    }

    void sendBotTurn({
      kind: "selection",
      value: opt.value,
      text: opt.title,
      expectedState,
    });
  };

  const handleSubmitForm = (values: Record<string, string>, sourceMsg: BotMessage) => {
    void sendBotTurn({
      kind: "form",
      formValues: values,
      expectedState: sourceMsg.stepState ?? session.currentState,
    });
  };

  const handleInstallClick = async () => {
    setAccountMenuOpen(false);
    if (canPromptInstall) {
      await promptInstall();
      return;
    }
    setInstallModalOpen(true);
  };

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#F7F8FA] font-sans text-[#1C2430]">
      {/* Mobile Chat Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#FFFFFF] px-3.5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mobile/icon-192.png"
            alt="Thunder"
            className="h-9 w-9 shrink-0 rounded-xl"
          />
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[#1C2430]">
              Thunder Bot
            </h1>
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setWorkspaceMenuOpen((v) => !v);
              }}
              className="mt-0.5 inline-flex max-w-[180px] items-center gap-1 truncate text-[12px] font-normal text-[#64748B] hover:text-[#EA580C]"
            >
              <span className="truncate">{currentWorkspace.name}</span>
              <svg className="h-3 w-3 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!isStandalone && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="inline-flex min-h-[34px] items-center rounded-full border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-xs font-medium text-[#EA580C] transition-colors hover:bg-[#FFF0E3]"
            >
              Install
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setWorkspaceMenuOpen(false);
              setAccountMenuOpen((v) => !v);
            }}
            aria-label="Account menu"
            aria-expanded={accountMenuOpen}
            className="flex h-8.5 w-8.5 items-center justify-center rounded-full border border-[#E5E7EB] bg-[#F7F8FA] text-xs font-semibold text-[#1C2430] transition-colors hover:border-[#D1D5DB]"
          >
            {displayName.slice(0, 1).toUpperCase()}
          </button>
        </div>

        {/* Workspace Dropdown */}
        {workspaceMenuOpen && (
          <div className="absolute left-3 top-full z-30 mt-1.5 w-64 rounded-2xl border border-[#DCE5EF] bg-[#FFFFFF] p-2 shadow-lg">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Workspaces
            </div>
            <div className="mt-1 space-y-1">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  disabled={isSwitchingWs || isLoadingWorkspace}
                  onClick={() => handleSelectWorkspace(ws.id, ws.name)}
                  className={`flex min-h-[40px] w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                    ws.id === currentWorkspace.id
                      ? "bg-[#FFF3E8] font-semibold text-[#C2410C]"
                      : "text-[#1C2430] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <span className="truncate">{ws.name}</span>
                  {ws.id === currentWorkspace.id && <span className="text-[10px]">Active</span>}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Account Menu */}
        {accountMenuOpen && (
          <div className="absolute right-3 top-full z-30 mt-1.5 w-64 rounded-2xl border border-[#DCE5EF] bg-[#FFFFFF] p-2 shadow-lg">
            <div className="border-b border-[#DCE5EF] px-2.5 py-2">
              <div className="truncate text-xs font-semibold text-[#1C2430]">{displayName}</div>
              <div className="truncate text-[11px] text-[#64748B]">{user.email}</div>
            </div>
            <div className="mt-1.5 space-y-1">
              {!isStandalone && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="flex min-h-[40px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[#1C2430] hover:bg-[#F8FAFC]"
                >
                  Install Thunder App
                </button>
              )}
              <Link
                href="/dashboard"
                onClick={() => setAccountMenuOpen(false)}
                className="flex min-h-[40px] w-full items-center rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#1C2430] hover:bg-[#F8FAFC]"
              >
                Open Desktop Website
              </Link>
              <form action="/auth/signout" method="post">
                <input type="hidden" name="next" value="/mobile/bot" />
                <button
                  type="submit"
                  className="flex min-h-[40px] w-full items-center rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  Log out
                </button>
              </form>
            </div>
          </div>
        )}
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs font-medium text-amber-900"
        >
          You are offline. Reconnect to sync with your Thunder workspace.
        </div>
      )}

      {/* Conversation Area */}
      <main
        onClick={() => {
          if (workspaceMenuOpen) setWorkspaceMenuOpen(false);
          if (accountMenuOpen) setAccountMenuOpen(false);
        }}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4"
      >
        <div className="mx-auto flex max-w-2xl flex-col gap-3">
          {isLoadingWorkspace ? (
            <BotTypingIndicator />
          ) : (
            messages.map((msg, idx) => {
              const isLatestBot =
                msg.sender === "bot" &&
                messages.slice(idx + 1).every((later) => later.sender !== "bot");
              return (
                <BotMessageBubble
                  key={`${msg.id}-${idx}`}
                  message={msg}
                  busy={isSwitchingWs || isLoadingWorkspace || isBotBusy}
                  isLatestBot={isLatestBot}
                  onAction={handleAction}
                  onSelectOption={handleSelectOption}
                  onSubmitForm={handleSubmitForm}
                />
              );
            })
          )}
          {(isBotBusy || isSwitchingWs) && !isLoadingWorkspace && <BotTypingIndicator />}
          <div ref={listEndRef} />
        </div>
      </main>

      {/* Command Suggestion Popover + Message Composer */}
      <footer className="relative z-20 shrink-0 border-t border-[#E5E7EB] bg-[#FFFFFF] px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
        {showCommandMenu && (
          <div
            role="listbox"
            aria-label="Bot commands"
            className="mx-auto mb-2 max-h-56 max-w-2xl overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-1.5 shadow-lg"
          >
            {filteredCommands.length > 0 ? (
              filteredCommands.map((cmd) => (
                <button
                  key={cmd.command}
                  type="button"
                  onClick={() => {
                    appendUserAndRun(cmd.command);
                    inputRef.current?.focus();
                  }}
                  className="flex min-h-[42px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors hover:bg-[#FFF0E3]"
                >
                  <span className="font-mono font-semibold text-[#EA580C]">{cmd.command}</span>
                  <span className="truncate text-[#526174]">{cmd.description}</span>
                </button>
              ))
            ) : (
              <div className="px-3 py-2 text-xs text-[#64748B]">No matching commands.</div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            appendUserAndRun(input);
          }}
          className="mx-auto flex max-w-2xl items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setCommandMenuOpen((v) => !v)}
            aria-label="Command menu"
            aria-expanded={showCommandMenu}
            title="Commands (/)"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition-colors ${
              showCommandMenu
                ? "border-[#E5E7EB] bg-[#FFF0E3] text-[#EA580C]"
                : "border-[#E5E7EB] bg-[#F7F8FA] text-[#526174] hover:text-[#1C2430]"
            }`}
          >
            /
          </button>

          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                appendUserAndRun(input);
              }
            }}
            placeholder="Message Thunder..."
            aria-label="Message Thunder Bot"
            className="max-h-28 min-h-[42px] flex-1 resize-none rounded-full border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[14.5px] leading-snug text-[#1C2430] placeholder:text-[#71717A] focus:border-[#D1D5DB] focus:bg-[#FFFFFF] focus:outline-none"
          />

          <button
            type="submit"
            disabled={!input.trim() || isSwitchingWs || isBotBusy}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FF7A1A] text-white transition-colors hover:bg-[#F06B0C] disabled:opacity-45"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m22 2-7 20-4-9-9-4Z" />
              <path d="M22 2 11 13" />
            </svg>
          </button>
        </form>
      </footer>

      {/* Install Instructions Modal (iOS / Desktop / Android fallback) */}
      {installModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setInstallModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install Thunder"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#1C2430]">Install Thunder</h2>
              <button
                type="button"
                onClick={() => setInstallModalOpen(false)}
                className="rounded-lg border border-[#DCE5EF] px-2.5 py-1 text-xs font-medium text-[#526174]"
              >
                Close
              </button>
            </div>
            {canPromptInstall ? (
              <div className="mt-3 space-y-3">
                <p className="text-xs leading-relaxed text-[#526174]">
                  Install Thunder Bot as a standalone app for instant access to your creator workspace.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const accepted = await promptInstall();
                    if (accepted) setInstallModalOpen(false);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#FF7A1A] px-4 text-sm font-medium text-white transition hover:bg-[#F06B0C]"
                >
                  Install Thunder Bot
                </button>
              </div>
            ) : isIos ? (
              <ol className="mt-3 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-[#526174]">
                <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> — Thunder will open directly into Thunder Bot.</li>
              </ol>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-[#526174]">
                <li>Open your browser menu (<strong>⋮</strong> in Chrome on Android).</li>
                <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                <li>Launch <strong>Thunder</strong> from your home screen.</li>
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
