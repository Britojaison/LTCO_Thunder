import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import {
  OTP_MAX_ATTEMPTS,
  checkOtpIpRateLimit,
  devFindLatestOtp,
  devUpdateOtp,
  extractClientIp,
  isMissingOtpTable,
  normalizeResetEmail,
  signResetSessionToken,
  verifyOtpHash,
} from "@/lib/auth/password-reset";

const bodySchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address")),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code"),
});

export async function POST(request: NextRequest) {
  try {
    const ipRate = checkOtpIpRateLimit(extractClientIp(request.headers), "verify");
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } },
      );
    }

    const raw = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid verification code." },
        { status: 400 },
      );
    }

    const email = normalizeResetEmail(parsed.data.email);
    const otp = parsed.data.otp.trim();
    const isDev = process.env.NODE_ENV !== "production";
    const admin = createAdminClient();

    if (!admin && !isDev) {
      console.error("verify-otp error: SUPABASE_SERVICE_ROLE_KEY is not configured.");
      return NextResponse.json(
        { error: "Password reset service is temporarily unavailable." },
        { status: 500 },
      );
    }

    let useDevFallback = !admin;
    let record: { id: string; otp_hash: string; attempts: number; expires_at: string; used: boolean } | null = null;

    if (admin) {
      const { data, error: fetchErr } = await admin
        .from("password_reset_otps")
        .select("id, otp_hash, attempts, expires_at, used")
        .eq("email", email)
        .eq("used", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (fetchErr) {
        if (isDev && isMissingOtpTable(fetchErr)) {
          useDevFallback = true;
        } else {
          console.error("verify-otp error:", fetchErr);
          return NextResponse.json({ error: "Unable to verify code right now." }, { status: 500 });
        }
      } else {
        record = data as typeof record;
      }
    }

    if (useDevFallback) {
      record = devFindLatestOtp(email, true);
    }

    if (!record) {
      return NextResponse.json(
        { error: "Verification code is invalid or expired. Please request a new code." },
        { status: 400 },
      );
    }

    if (Date.parse(record.expires_at) <= Date.now()) {
      if (useDevFallback) {
        devUpdateOtp(record.id, { used: true });
      } else {
        await admin!.from("password_reset_otps").update({ used: true }).eq("id", record.id);
      }
      return NextResponse.json(
        { error: "Verification code has expired. Please request a new code." },
        { status: 400 },
      );
    }

    const currentAttempts = typeof record.attempts === "number" ? record.attempts : 0;
    if (currentAttempts >= OTP_MAX_ATTEMPTS) {
      if (useDevFallback) {
        devUpdateOtp(record.id, { used: true });
      } else {
        await admin!.from("password_reset_otps").update({ used: true }).eq("id", record.id);
      }
      return NextResponse.json(
        { error: "Too many failed attempts. Please request a new verification code." },
        { status: 400 },
      );
    }

    const valid = verifyOtpHash(email, otp, record.otp_hash);
    if (!valid) {
      const nextAttempts = currentAttempts + 1;
      const patch = {
        attempts: nextAttempts,
        ...(nextAttempts >= OTP_MAX_ATTEMPTS ? { used: true } : {}),
      };
      if (useDevFallback) {
        devUpdateOtp(record.id, patch);
      } else {
        await admin!
          .from("password_reset_otps")
          .update(patch)
          .eq("id", record.id)
          .eq("used", false)
          .eq("attempts", currentAttempts);
      }

      return NextResponse.json(
        {
          error:
            nextAttempts >= OTP_MAX_ATTEMPTS
              ? "Too many failed attempts. Please request a new verification code."
              : "Invalid code",
        },
        { status: 400 },
      );
    }

    const resetSessionToken = signResetSessionToken({
      otpId: record.id,
      email,
    });

    return NextResponse.json({
      ok: true,
      reset_session_token: resetSessionToken,
    });
  } catch (err) {
    console.error("verify-otp error:", err);
    return NextResponse.json(
      { error: "Unable to verify code right now." },
      { status: 500 },
    );
  }
}
