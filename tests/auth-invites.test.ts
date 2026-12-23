import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/lib/services/errors";
import { NextRequest } from "next/server";
import { acceptInvite, createInvite, removeMember } from "@/lib/services/team";
import type { Db } from "@/lib/supabase/server";

const {
  redirectMock,
  createClientMock,
  createAdminClientMock,
  inviteInfoMock,
} = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`);
    (err as Error & { digest?: string }).digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  createClientMock: vi.fn(),
  createAdminClientMock: vi.fn(),
  inviteInfoMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    NEXT_PUBLIC_SITE_URL: "https://app.thunder.test",
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: createClientMock,
  createAdminClient: createAdminClientMock,
}));
vi.mock("@/lib/services/team", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/team")>();
  return { ...actual, inviteInfo: inviteInfoMock };
});

import { signUp } from "@/app/login/actions";
import { GET as authCallback } from "@/app/auth/callback/route";

const VALID_TOKEN = "a".repeat(32);

function makeForm(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("signUp edge cases", () => {
  const authSignUp = vi.fn();
  const authSignInWithPassword = vi.fn();
  const adminCreateUser = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    createClientMock.mockResolvedValue({
      auth: {
        signUp: authSignUp,
        signInWithPassword: authSignInWithPassword,
      },
    });
    createAdminClientMock.mockReturnValue({
      auth: {
        admin: { createUser: adminCreateUser },
      },
    });
  });

  it("rejects invalid email and short passwords", async () => {
    const badEmail = await signUp({}, makeForm({ email: "not-an-email", password: "password123" }));
    expect(badEmail.error).toBe("Enter a valid email");

    const shortPw = await signUp({}, makeForm({ email: "user@88gb.in", password: "short" }));
    expect(shortPw.error).toBe("Password must be at least 8 characters");
    expect(authSignUp).not.toHaveBeenCalled();
    expect(adminCreateUser).not.toHaveBeenCalled();
  });

  it("auto-confirms invited user via admin client when invite is open and email matches (case-insensitive)", async () => {
    inviteInfoMock.mockResolvedValue({
      workspace_name: "88GB",
      email: "shreya@88gb.in",
      status: "open",
    });
    adminCreateUser.mockResolvedValue({ error: null });
    authSignInWithPassword.mockResolvedValue({ error: null });

    await expect(
      signUp({}, makeForm({
        email: "Shreya@88GB.in",
        password: "strongpassword",
        next: `/invite/${VALID_TOKEN}`,
      })),
    ).rejects.toThrow(`NEXT_REDIRECT:/invite/${VALID_TOKEN}`);

    expect(adminCreateUser).toHaveBeenCalledWith({
      email: "shreya@88gb.in",
      password: "strongpassword",
      email_confirm: true,
    });
    expect(authSignInWithPassword).toHaveBeenCalledWith({
      email: "shreya@88gb.in",
      password: "strongpassword",
    });
    expect(authSignUp).not.toHaveBeenCalled();
  });

  it("blocks signup when email does not match an open invite", async () => {
    inviteInfoMock.mockResolvedValue({
      workspace_name: "88GB",
      email: "shreya@88gb.in",
      status: "open",
    });

    const res = await signUp({}, makeForm({
      email: "other@88gb.in",
      password: "strongpassword",
      next: `/invite/${VALID_TOKEN}`,
    }));

    expect(res.error).toBe("This invite was sent to shreya@88gb.in. Sign up with that email to join.");
    expect(adminCreateUser).not.toHaveBeenCalled();
    expect(authSignUp).not.toHaveBeenCalled();
  });

  it("returns friendly message if invited email is already registered", async () => {
    inviteInfoMock.mockResolvedValue({
      workspace_name: "88GB",
      email: "shreya@88gb.in",
      status: "open",
    });
    adminCreateUser.mockResolvedValue({
      error: { message: "A user with this email address has already been registered" },
    });

    const res = await signUp({}, makeForm({
      email: "shreya@88gb.in",
      password: "strongpassword",
      next: `/invite/${VALID_TOKEN}`,
    }));

    expect(res.error).toBe("An account with this email already exists. Please sign in instead.");
    expect(authSignInWithPassword).not.toHaveBeenCalled();
  });

  it("falls back to standard signUp when SUPABASE_SERVICE_ROLE_KEY is not configured", async () => {
    inviteInfoMock.mockResolvedValue({
      workspace_name: "88GB",
      email: "shreya@88gb.in",
      status: "open",
    });
    createAdminClientMock.mockReturnValue(null);
    authSignUp.mockResolvedValue({ data: { session: null }, error: null });

    const res = await signUp({}, makeForm({
      email: "shreya@88gb.in",
      password: "strongpassword",
      next: `/invite/${VALID_TOKEN}`,
    }));

    expect(authSignUp).toHaveBeenCalledWith({
      email: "shreya@88gb.in",
      password: "strongpassword",
      options: {
        emailRedirectTo: `https://app.thunder.test/auth/callback?next=${encodeURIComponent(`/invite/${VALID_TOKEN}`)}`,
      },
    });
    expect(res.message).toContain("Check your email");
  });

  it.each(["expired", "accepted"])("keeps %s invites from starting sign-up", async (status) => {
    inviteInfoMock.mockResolvedValue({
      workspace_name: "88GB",
      email: "shreya@88gb.in",
      status,
    });

    const res = await signUp({}, makeForm({
      email: "shreya@88gb.in",
      password: "strongpassword",
      next: `/invite/${VALID_TOKEN}`,
    }));

    expect(adminCreateUser).not.toHaveBeenCalled();
    expect(authSignUp).not.toHaveBeenCalled();
    expect(res.error).toContain(status === "expired" ? "expired" : "already accepted");
  });

  it("leaves an invitation available when the account was created but sign-in failed", async () => {
    inviteInfoMock.mockResolvedValue({ workspace_name: "88GB", email: " SHREYA@88GB.in ", status: "open" });
    adminCreateUser.mockResolvedValue({ error: null });
    authSignInWithPassword.mockResolvedValue({ error: { message: "Sign-in failed" } });
    const result = await signUp({}, makeForm({ email: " Shreya@88GB.in ", password: "strongpassword", next: `/invite/${VALID_TOKEN}` }));
    expect(result.error).toBe("Sign-in failed");
    expect(adminCreateUser).toHaveBeenCalledWith(expect.objectContaining({ email: "shreya@88gb.in" }));
    expect(authSignUp).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("sanitizes open-redirect next values like //evil.com to /onboarding", async () => {
    authSignUp.mockResolvedValue({ data: { session: { access_token: "tok" } }, error: null });

    await expect(
      signUp({}, makeForm({
        email: "newuser@88gb.in",
        password: "strongpassword",
        next: "//evil.com",
      })),
    ).rejects.toThrow("NEXT_REDIRECT:/onboarding");

    expect(authSignUp).toHaveBeenCalledWith({
      email: "newuser@88gb.in",
      password: "strongpassword",
      options: {
        emailRedirectTo: "https://app.thunder.test/auth/callback?next=%2Fonboarding",
      },
    });
  });
});

it("preserves the invite through confirmation failure or fallback without losing the invite path", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "forbidden" } });
  const exchangeCodeForSession = vi.fn()
    .mockResolvedValueOnce({ error: { message: "Expired code" } })
    .mockResolvedValueOnce({ error: null });
  createClientMock.mockResolvedValue({ auth: { exchangeCodeForSession }, rpc });
  const next = `/invite/${VALID_TOKEN}`;
  const request = () => new NextRequest(`https://app.thunder.test/auth/callback?${new URLSearchParams({ code: "test-code", next })}`);
  const failure = new URL((await authCallback(request())).headers.get("location")!);
  expect(failure.pathname).toBe("/login");
  expect(failure.searchParams.get("next")).toBe(next);
  expect((await authCallback(request())).headers.get("location")).toBe(`https://app.thunder.test${next}`);
  expect(rpc).toHaveBeenCalledWith("accept_invite_thunder", { p_token: VALID_TOKEN, p_full_name: null });
});

describe("team invite service edge cases", () => {
  function makeQuery(result: unknown) {
    const q = {
      select: vi.fn(),
      insert: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      eq: vi.fn(),
      ilike: vi.fn(),
      is: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue(result),
      single: vi.fn().mockResolvedValue(result),
    };
    for (const fn of [q.select, q.insert, q.update, q.delete, q.eq, q.ilike, q.is, q.order, q.limit]) {
      fn.mockReturnValue(q);
    }
    return q;
  }

  it("rejects invalid invite emails", async () => {
    const db = { from: vi.fn() } as unknown as Db;
    await expect(createInvite(db, "ws-1", "user-1", "bad-email")).rejects.toThrow(ServiceError);
    await expect(createInvite(db, "ws-1", "user-1", "")).rejects.toThrow("Enter a valid email");
  });

  it("rejects inviting someone who is already a workspace member", async () => {
    const membersQ = makeQuery({ data: { user_id: "existing-u" }, error: null });
    const db = { from: vi.fn(() => membersQ) } as unknown as Db;

    await expect(createInvite(db, "ws-1", "user-1", "  Shreya@88GB.in "))
      .rejects.toThrow("shreya@88gb.in is already in the team.");
  });

  it("refreshes expiry instead of duplicating an existing open invite", async () => {
    const membersQ = makeQuery({ data: null, error: null });
    const inviteSelectQ = makeQuery({ data: { id: "inv-1", token: "existing-tok" }, error: null });
    const inviteUpdateQ = makeQuery({ data: { token: "existing-tok" }, error: null });

    let inviteCalls = 0;
    const db = {
      from: vi.fn((table: string) => {
        if (table === "workspace_members_thunder") return membersQ;
        inviteCalls++;
        return inviteCalls === 1 ? inviteSelectQ : inviteUpdateQ;
      }),
    } as unknown as Db;

    const token = await createInvite(db, "ws-1", "user-1", "Shreya@88GB.in");
    expect(token).toBe("existing-tok");
    expect(inviteUpdateQ.update).toHaveBeenCalledTimes(1);
    expect(inviteUpdateQ.is).toHaveBeenCalledWith("accepted_at", null);
  });

  it("creates a new invite and normalizes email to lowercase", async () => {
    const membersQ = makeQuery({ data: null, error: null });
    const inviteSelectQ = makeQuery({ data: null, error: null });
    const inviteInsertQ = makeQuery({ data: { token: "new-tok-123" }, error: null });

    let inviteCalls = 0;
    const db = {
      from: vi.fn((table: string) => {
        if (table === "workspace_members_thunder") return membersQ;
        inviteCalls++;
        return inviteCalls === 1 ? inviteSelectQ : inviteInsertQ;
      }),
    } as unknown as Db;

    const token = await createInvite(db, "ws-1", "user-1", "  Ibrahim_Rao@88GB.in ");
    expect(token).toBe("new-tok-123");
    expect(inviteInsertQ.insert).toHaveBeenCalledWith({
      workspace_id: "ws-1",
      email: "ibrahim_rao@88gb.in",
      invited_by: "user-1",
    });
    expect(inviteSelectQ.ilike).toHaveBeenCalledWith("email", "ibrahim\\_rao@88gb.in");
  });

  it("returns null from inviteInfo for malformed tokens without calling RPC", async () => {
    const { inviteInfo: realInviteInfo } = await vi.importActual<typeof import("@/lib/services/team")>("@/lib/services/team");
    const rpc = vi.fn();
    const db = { rpc } as unknown as Db;
    expect(await realInviteInfo(db, "not-a-valid-token")).toBeNull();
    expect(await realInviteInfo(db, "a".repeat(31))).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps acceptInvite RPC errors for wrong email (42501) and expired/used (P0002)", async () => {
    const dbWrongEmail = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "forbidden" } }),
    } as unknown as Db;
    await expect(acceptInvite(dbWrongEmail, VALID_TOKEN)).rejects.toMatchObject({
      code: "forbidden",
    });

    const dbExpired = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "P0002", message: "missing" } }),
    } as unknown as Db;
    await expect(acceptInvite(dbExpired, VALID_TOKEN)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("normalizes case for read-only lookup and acceptance", async () => {
    const { inviteInfo: realInviteInfo } = await vi.importActual<typeof import("@/lib/services/team")>("@/lib/services/team");
    const wsUuid = "11111111-1111-4111-8111-111111111111";
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: [{ workspace_name: "Agency", email: "member@agency.test", status: "joined" }], error: null })
      .mockResolvedValueOnce({ data: wsUuid, error: null });
    const db = { rpc } as unknown as Db;
    await expect(realInviteInfo(db, VALID_TOKEN.toUpperCase())).resolves.toMatchObject({ status: "joined" });
    expect(rpc.mock.calls).toEqual([["invite_info_thunder", { p_token: VALID_TOKEN }]]);
    await expect(acceptInvite(db, VALID_TOKEN.toUpperCase(), " Sam ")).resolves.toBe(wsUuid);
    expect(rpc).toHaveBeenLastCalledWith("accept_invite_thunder", { p_token: VALID_TOKEN, p_full_name: "Sam" });
  });

  it("prevents removing yourself or the last member of a workspace", async () => {
    const db = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({
          data: [{ user_id: "u-2", full_name: "Only Member", email: "only@88gb.in", joined_at: "2026-01-01" }],
          error: null,
        }),
      })),
    } as unknown as Db;

    await expect(removeMember(db, "ws-1", "u-1", "u-1"))
      .rejects.toThrow("You can't remove yourself.");
    await expect(removeMember(db, "ws-1", "u-2", "u-1"))
      .rejects.toThrow("A workspace needs at least one member.");
  });
});
