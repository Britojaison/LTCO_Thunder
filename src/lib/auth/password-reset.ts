import "server-only";
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSmtpConfigured, sendSmtpEmail } from "@/lib/mailer";

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const RESET_TOKEN_EXPIRY_MS = 10 * 60 * 1000;
export const OTP_RATE_LIMIT_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

function resetSecret(): string {
  const configured =
    process.env.PASSWORD_RESET_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("PASSWORD_RESET_SECRET or SUPABASE_SERVICE_ROLE_KEY must be configured in production.");
  }
  return "thunder-dev-password-reset-secret";
}

const ipBuckets = new Map<string, { count: number; resetAt: number }>();

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "unknown";
}

export function checkOtpIpRateLimit(
  ip: string,
  action: "send" | "verify" | "reset",
  limit = action === "send" ? 10 : 20,
  windowMs = 10 * 60 * 1000,
): { allowed: boolean; retryAfterSeconds: number } {
  const key = `${action}:${ip}`;
  const now = Date.now();
  const existing = ipBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    ipBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function normalizeResetEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac("sha256", resetSecret())
    .update(`otp:${normalizeResetEmail(email)}:${otp.trim()}`)
    .digest("hex");
}

export function verifyOtpHash(email: string, otp: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOtp(email, otp), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function otpExpiryIso(): string {
  return new Date(Date.now() + OTP_EXPIRY_MS).toISOString();
}

export function signResetSessionToken(payload: { otpId: string; email: string }): string {
  const body = {
    otpId: payload.otpId,
    email: normalizeResetEmail(payload.email),
    exp: Date.now() + RESET_TOKEN_EXPIRY_MS,
  };
  const encoded = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", resetSecret()).update(`rst:${encoded}`).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyResetSessionToken(
  token: string,
): { valid: true; otpId: string; email: string } | { valid: false; reason: string } {
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false, reason: "Invalid reset session token." };
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", resetSecret()).update(`rst:${encoded}`).digest("base64url");
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, reason: "Invalid reset session token." };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      otpId?: string;
      email?: string;
      exp?: number;
    };
    if (!parsed.otpId || !parsed.email || typeof parsed.exp !== "number") {
      return { valid: false, reason: "Invalid reset session token." };
    }
    if (Date.now() > parsed.exp) {
      return { valid: false, reason: "Reset session expired. Please verify your code again." };
    }
    return { valid: true, otpId: parsed.otpId, email: normalizeResetEmail(parsed.email) };
  } catch {
    return { valid: false, reason: "Invalid reset session token." };
  }
}

export async function findAuthUserByEmail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any, any>,
  email: string,
): Promise<{ id: string; email: string } | null> {
  const target = normalizeResetEmail(email);

  // 1. Fast lookup via workspace_members_thunder (avoids GoTrue listUsers 500 bug)
  const { data: member, error: memberErr } = await admin
    .from("workspace_members_thunder")
    .select("user_id, email")
    .ilike("email", target)
    .limit(1)
    .maybeSingle();

  if (!memberErr && member?.user_id) {
    return {
      id: member.user_id as string,
      email: normalizeResetEmail((member.email as string | null) ?? target),
    };
  }

  // 2. Fallback for users without a workspace membership: direct single-user lookup
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: target,
  });

  if (linkErr || !linkData?.user?.id) {
    return null;
  }

  return {
    id: linkData.user.id,
    email: normalizeResetEmail(linkData.user.email ?? target),
  };
}

export function buildResetOtpEmailHtml(otp: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Thunder Password Reset</title>
  </head>
  <body style="margin:0;padding:32px 16px;background-color:#0B0C0E;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F4F4F5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;margin:0 auto;background-color:#141518;border:1px solid #262830;border-radius:16px;padding:32px;">
      <tr>
        <td>
          <div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#F4F4F5;margin-bottom:8px;">
            Thunder
          </div>
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#FFFFFF;">
            Reset your password
          </h1>
          <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#A1A1AA;">
            Enter the 6-digit verification code below to reset your Thunder password. This code expires in 10 minutes.
          </p>
          <div style="margin:0 0 24px;padding:18px 20px;background-color:#0B0C0E;border:1px solid #262830;border-radius:12px;text-align:center;">
            <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#F97316;">
              ${otp}
            </span>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#71717A;">
            If you didn&rsquo;t request a password reset, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendResetOtpEmail(to: string, otp: string): Promise<void> {
  const subject = "Your Thunder password reset code";
  const html = buildResetOtpEmailHtml(otp);
  const text = `Your Thunder password reset code is ${otp}. It expires in 10 minutes.`;

  if (isSmtpConfigured()) {
    await sendSmtpEmail({ to, subject, html, text });
    return;
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress = process.env.RESEND_FROM_EMAIL?.trim() || "Thunder <onboarding@resend.dev>";

  if (resendApiKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [to],
        subject,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      console.error("[password-reset] Resend email error:", res.status, bodyText);
      if (process.env.NODE_ENV !== "production" && res.status === 403) {
        console.warn("[password-reset] Resend sandbox restriction (verify domain at resend.com/domains). Falling back to [DEV OTP].");
        console.log(`[DEV OTP] ${to}: ${otp}`);
        return;
      }
      throw new Error("Failed to send verification email.");
    }
    return;
  }

  if (process.env.NODE_ENV !== "production") {
    console.log(`[DEV OTP] ${to}: ${otp}`);
    return;
  }

  console.error("[password-reset] No email provider configured (set SMTP_* or RESEND_API_KEY).");
  throw new Error("Email service is not configured.");
}

export interface OtpRecord {
  id: string;
  email: string;
  otp_hash: string;
  attempts: number;
  expires_at: string;
  used: boolean;
  created_at: string;
}

const g = globalThis as unknown as { __thunderDevOtps?: OtpRecord[] };
function devStore(): OtpRecord[] {
  if (!g.__thunderDevOtps) g.__thunderDevOtps = [];
  return g.__thunderDevOtps;
}

export function isMissingOtpTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || (/password_reset_otps/i.test(err.message ?? "") && /does not exist|schema cache/i.test(err.message ?? ""));
}

export function isInvalidApiKeyError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return /invalid api key/i.test(err.message ?? "");
}

export function devSaveOtp(record: Omit<OtpRecord, "id" | "created_at">): OtpRecord {
  const row: OtpRecord = {
    ...record,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  };
  devStore().unshift(row);
  return row;
}

export function devFindLatestOtp(email: string, onlyUnused = true): OtpRecord | null {
  const norm = normalizeResetEmail(email);
  return (
    devStore().find((r) => r.email === norm && (!onlyUnused || !r.used)) ?? null
  );
}

export function devFindOtpById(id: string, email: string): OtpRecord | null {
  const norm = normalizeResetEmail(email);
  return devStore().find((r) => r.id === id && r.email === norm) ?? null;
}

export function devInvalidateOtps(email: string) {
  const norm = normalizeResetEmail(email);
  for (const r of devStore()) {
    if (r.email === norm && !r.used) r.used = true;
  }
}

export function devUpdateOtp(id: string, patch: Partial<Pick<OtpRecord, "attempts" | "used">>) {
  const row = devStore().find((r) => r.id === id);
  if (!row) return;
  if (typeof patch.attempts === "number") row.attempts = patch.attempts;
  if (typeof patch.used === "boolean") row.used = patch.used;
}
