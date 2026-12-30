import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import {
  OTP_RATE_LIMIT_SECONDS,
  checkOtpIpRateLimit,
  devFindLatestOtp,
  devInvalidateOtps,
  devSaveOtp,
  extractClientIp,
  findAuthUserByEmail,
  generateSixDigitOtp,
  hashOtp,
  isInvalidApiKeyError,
  isMissingOtpTable,
  normalizeResetEmail,
  otpExpiryIso,
  sendResetOtpEmail,
} from "@/lib/auth/password-reset";

const bodySchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address")),
});

const GENERIC_SUCCESS =
  "If an account exists for this email, a 6-digit verification code has been sent.";

export async function POST(request: NextRequest) {
  try {
    const ipRate = checkOtpIpRateLimit(extractClientIp(request.headers), "send");
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } },
      );
    }

    const raw = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Enter a valid email address." },
        { status: 400 },
      );
    }

    const email = normalizeResetEmail(parsed.data.email);
    const isDev = process.env.NODE_ENV !== "production";
    const admin = createAdminClient();

    if (!admin && !isDev) {
      console.error("send-otp error: SUPABASE_SERVICE_ROLE_KEY is not configured.");
      return NextResponse.json(
        { error: "Password reset service is temporarily unavailable." },
        { status: 500 },
      );
    }

    const cutoffMs = Date.now() - OTP_RATE_LIMIT_SECONDS * 1000;
    const cutoffIso = new Date(cutoffMs).toISOString();

    let useDevFallback = !admin;
    if (admin) {
      const { data: recentOtp, error: rateErr } = await admin
        .from("password_reset_otps")
        .select("id, created_at")
        .eq("email", email)
        .gte("created_at", cutoffIso)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (rateErr) {
        if (isDev && isMissingOtpTable(rateErr)) {
          console.warn("send-otp warning: password_reset_otps table missing; using local dev OTP fallback. Apply migration 20261215000027_password_reset_otps.sql.");
          useDevFallback = true;
        } else {
          console.error("send-otp error:", rateErr);
          const msg =
            isDev && isInvalidApiKeyError(rateErr)
              ? "Invalid SUPABASE_SERVICE_ROLE_KEY in .env.local. Copy the valid service_role / secret key from Supabase Project Settings → API."
              : "Unable to process password reset right now.";
          return NextResponse.json({ error: msg }, { status: 500 });
        }
      } else if (recentOtp) {
        return NextResponse.json(
          { error: "Please wait 60 seconds before requesting another code." },
          { status: 429 },
        );
      }
    }

    if (useDevFallback) {
      const recentDev = devFindLatestOtp(email, false);
      if (recentDev && Date.parse(recentDev.created_at) >= cutoffMs) {
        return NextResponse.json(
          { error: "Please wait 60 seconds before requesting another code." },
          { status: 429 },
        );
      }

      devInvalidateOtps(email);
      const otp = generateSixDigitOtp();
      devSaveOtp({
        email,
        otp_hash: hashOtp(email, otp),
        attempts: 0,
        expires_at: otpExpiryIso(),
        used: false,
      });
      await sendResetOtpEmail(email, otp);
      return NextResponse.json({ ok: true, message: GENERIC_SUCCESS });
    }

    const { error: invalidateErr } = await admin!
      .from("password_reset_otps")
      .update({ used: true })
      .eq("email", email)
      .eq("used", false);

    if (invalidateErr) {
      console.error("send-otp error (invalidate previous):", invalidateErr);
    }

    const user = await findAuthUserByEmail(admin!, email);
    if (user) {
      const otp = generateSixDigitOtp();
      const otpHash = hashOtp(email, otp);

      const { error: insertErr } = await admin!.from("password_reset_otps").insert({
        email,
        otp_hash: otpHash,
        attempts: 0,
        expires_at: otpExpiryIso(),
        used: false,
      });

      if (insertErr) {
        console.error("send-otp error (insert):", insertErr);
        return NextResponse.json(
          { error: "Unable to generate verification code. Please try again." },
          { status: 500 },
        );
      }

      await sendResetOtpEmail(email, otp);
    }

    return NextResponse.json({ ok: true, message: GENERIC_SUCCESS });
  } catch (err) {
    console.error("send-otp error:", err);
    return NextResponse.json(
      { error: "Unable to send verification code right now." },
      { status: 500 },
    );
  }
}
