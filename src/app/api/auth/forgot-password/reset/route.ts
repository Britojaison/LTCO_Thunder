import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import {
  OTP_MAX_ATTEMPTS,
  devFindLatestOtp,
  devFindOtpById,
  devInvalidateOtps,
  devUpdateOtp,
  findAuthUserByEmail,
  isMissingOtpTable,
  normalizeResetEmail,
  verifyOtpHash,
  verifyResetSessionToken,
} from "@/lib/auth/password-reset";

const tokenBodySchema = z.object({
  reset_session_token: z.string().min(1),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

const otpBodySchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address")),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code"),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => ({}));
    const tokenParsed = tokenBodySchema.safeParse(raw);
    const otpParsed = otpBodySchema.safeParse(raw);

    if (!tokenParsed.success && !otpParsed.success) {
      const msg =
        (raw && typeof raw.newPassword === "string" && raw.newPassword.length < 8
          ? "Password must be at least 8 characters"
          : null) ?? "Invalid reset request.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const admin = createAdminClient();
    if (!admin) {
      console.error("reset error: SUPABASE_SERVICE_ROLE_KEY is not configured in .env.local.");
      return NextResponse.json(
        {
          error:
            "SUPABASE_SERVICE_ROLE_KEY is not configured in .env.local. Add it from Supabase Project Settings → API to update user passwords.",
        },
        { status: 500 },
      );
    }

    let email: string;
    let otpId: string;
    let newPassword: string;
    let useDevFallback = false;

    if (tokenParsed.success) {
      const verified = verifyResetSessionToken(tokenParsed.data.reset_session_token);
      if (!verified.valid) {
        return NextResponse.json({ error: verified.reason }, { status: 400 });
      }
      email = verified.email;
      otpId = verified.otpId;
      newPassword = tokenParsed.data.newPassword;

      const { data: record, error: recErr } = await admin
        .from("password_reset_otps")
        .select("id, expires_at, used, attempts")
        .eq("id", otpId)
        .eq("email", email)
        .maybeSingle();

      let effectiveRecord = record as { id: string; expires_at: string; used: boolean; attempts: number } | null;
      if (recErr) {
        if (process.env.NODE_ENV !== "production" && isMissingOtpTable(recErr)) {
          useDevFallback = true;
          effectiveRecord = devFindOtpById(otpId, email);
        } else {
          console.error("reset error (token lookup):", recErr);
          return NextResponse.json({ error: "Unable to reset password right now." }, { status: 500 });
        }
      }

      if (
        !effectiveRecord ||
        effectiveRecord.used ||
        Date.parse(effectiveRecord.expires_at) <= Date.now() ||
        (typeof effectiveRecord.attempts === "number" && effectiveRecord.attempts >= OTP_MAX_ATTEMPTS)
      ) {
        return NextResponse.json(
          { error: "Verification session has expired. Please request a new code." },
          { status: 400 },
        );
      }
    } else if (otpParsed.success) {
      email = normalizeResetEmail(otpParsed.data.email);
      newPassword = otpParsed.data.newPassword;

      const { data: record, error: recErr } = await admin
        .from("password_reset_otps")
        .select("id, otp_hash, expires_at, used, attempts")
        .eq("email", email)
        .eq("used", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      let effectiveRecord = record as {
        id: string;
        otp_hash: string;
        expires_at: string;
        used: boolean;
        attempts: number;
      } | null;

      if (recErr) {
        if (process.env.NODE_ENV !== "production" && isMissingOtpTable(recErr)) {
          useDevFallback = true;
          effectiveRecord = devFindLatestOtp(email, true);
        } else {
          console.error("reset error (otp lookup):", recErr);
          return NextResponse.json({ error: "Unable to reset password right now." }, { status: 500 });
        }
      }

      if (
        !effectiveRecord ||
        Date.parse(effectiveRecord.expires_at) <= Date.now() ||
        (typeof effectiveRecord.attempts === "number" && effectiveRecord.attempts >= OTP_MAX_ATTEMPTS) ||
        !verifyOtpHash(email, otpParsed.data.otp, effectiveRecord.otp_hash)
      ) {
        return NextResponse.json(
          { error: "Verification code is invalid or expired. Please request a new code." },
          { status: 400 },
        );
      }
      otpId = effectiveRecord.id;
    } else {
      return NextResponse.json({ error: "Invalid reset request." }, { status: 400 });
    }

    const user = await findAuthUserByEmail(admin, email);
    if (!user) {
      return NextResponse.json(
        { error: "Unable to reset password for this account." },
        { status: 400 },
      );
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(user.id, {
      password: newPassword,
    });
    if (updateErr) {
      console.error("reset error (updateUserById):", updateErr);
      return NextResponse.json(
        { error: updateErr.message || "Could not update password." },
        { status: 400 },
      );
    }

    if (useDevFallback) {
      devInvalidateOtps(email);
      devUpdateOtp(otpId, { used: true });
    } else {
      await admin
        .from("password_reset_otps")
        .update({ used: true })
        .eq("email", email)
        .eq("used", false);

      await admin
        .from("password_reset_otps")
        .update({ used: true })
        .eq("id", otpId);
    }

    return NextResponse.json({ ok: true, message: "Password updated successfully" });
  } catch (err) {
    console.error("reset error:", err);
    return NextResponse.json(
      { error: "Unable to reset password right now." },
      { status: 500 },
    );
  }
}
