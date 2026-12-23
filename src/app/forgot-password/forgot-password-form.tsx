"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Step = 1 | 2 | 3;

function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-6.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-3.17 4.49" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M1 1l22 22" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [email, setEmail] = useState("");
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [resetSessionToken, setResetSessionToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step === 2) {
      inputRefs.current[0]?.focus();
    }
  }, [step]);

  async function sendOtpRequest(targetEmail: string) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Unable to send verification code.");
      }
      setInfo(data.message || "If an account exists for this email, a 6-digit verification code has been sent.");
      setCooldown(60);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email address.");
      return;
    }
    await sendOtpRequest(trimmed);
  }

  function handleDigitChange(index: number, rawVal: string) {
    const cleaned = rawVal.replace(/\D/g, "");
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split("");
      setDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i++) {
          next[i] = chars[i] ?? "";
        }
        return next;
      });
      const focusIdx = Math.min(chars.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const chars = pasted.split("");
    setDigits(() => Array.from({ length: 6 }, (_, i) => chars[i] ?? ""));
    const focusIdx = Math.min(chars.length, 5);
    inputRefs.current[focusIdx]?.focus();
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const otp = digits.join("");
    if (otp.length !== 6) {
      setError("Enter all 6 digits of your verification code.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/auth/forgot-password/verify-otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), otp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Invalid code");
      }
      setResetSessionToken(data.reset_session_token);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid code");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reset_session_token: resetSessionToken,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Unable to reset password.");
      }
      setInfo("Password updated successfully");
      window.setTimeout(() => {
        router.push("/login?reset=success");
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset password.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-[#F97316]">
            Step {step} of 3
          </span>
          <Link href="/login" className="text-xs text-[#71717A] transition hover:text-[#18181B] hover:underline">
            Back to sign in
          </Link>
        </div>
        <h1 className="text-xl font-semibold text-[#18181B]">
          {step === 1 && "Forgot your password?"}
          {step === 2 && "Enter verification code"}
          {step === 3 && "Set a new password"}
        </h1>
        <p className="text-sm text-[#71717A]">
          {step === 1 && "Enter your email address and we’ll send a 6-digit verification code."}
          {step === 2 && `Enter the 6-digit code sent to ${email.trim()}.`}
          {step === 3 && "Choose a strong new password (at least 8 characters)."}
        </p>
      </div>

      {/* Step progress bar */}
      <div className="grid grid-cols-3 gap-2">
        {[1, 2, 3].map((s) => (
          <div
            key={s}
            className={`h-1 rounded-full transition-colors ${
              s <= step ? "bg-[#F97316]" : "bg-[#262830]"
            }`}
          />
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-[#DC2626]"
        >
          {error}
        </div>
      )}

      {info && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-[#15803D]"
        >
          {info}
        </div>
      )}

      {step === 1 && (
        <form onSubmit={handleSendOtp} className="space-y-4">
          <label className="block">
            <span className="text-sm font-medium text-[#18181B]">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@agency.com"
              className="mt-1.5 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] outline-none transition focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/25"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-gradient-to-b from-[#FF952E] to-[#FF7A1A] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(255,122,26,0.28)] transition hover:from-[#FF7A1A] hover:to-[#F06B0C] disabled:opacity-50"
          >
            {busy ? "Sending code..." : "Send 6-Digit Code"}
          </button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleVerifyOtp} className="space-y-5">
          <div className="flex justify-between gap-2" role="group" aria-label="6-digit verification code">
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={idx === 0 ? "one-time-code" : "off"}
                maxLength={1}
                value={digit}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                onPaste={handleDigitPaste}
                aria-label={`Digit ${idx + 1}`}
                className="h-12 w-11 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-center font-mono text-lg font-semibold text-[#18181B] outline-none transition focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/25 sm:w-12"
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={busy || digits.join("").length !== 6}
            className="w-full rounded-lg bg-gradient-to-b from-[#FF952E] to-[#FF7A1A] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(255,122,26,0.28)] transition hover:from-[#FF7A1A] hover:to-[#F06B0C] disabled:opacity-50"
          >
            {busy ? "Verifying..." : "Verify Code"}
          </button>

          <div className="flex items-center justify-between text-xs text-[#71717A]">
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setDigits(["", "", "", "", "", ""]);
                setError(null);
                setInfo(null);
              }}
              className="transition hover:text-[#18181B] hover:underline"
            >
              Change email
            </button>

            {cooldown > 0 ? (
              <span>Resend code in {cooldown}s</span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendOtpRequest(email.trim())}
                className="font-medium text-[#F97316] transition hover:text-[#FB923C] hover:underline disabled:opacity-50"
              >
                Resend code
              </button>
            )}
          </div>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <label className="block">
            <span className="text-sm font-medium text-[#18181B]">New Password</span>
            <div className="relative mt-1.5">
              <input
                type={showNew ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2.5 pr-10 text-sm text-[#18181B] placeholder:text-[#71717A] outline-none transition focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/25"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Hide new password" : "Show new password"}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-[#71717A] transition hover:text-[#18181B]"
              >
                <EyeIcon open={showNew} />
              </button>
            </div>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-[#18181B]">Confirm Password</span>
            <div className="relative mt-1.5">
              <input
                type={showConfirm ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                className="w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2.5 pr-10 text-sm text-[#18181B] placeholder:text-[#71717A] outline-none transition focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/25"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-[#71717A] transition hover:text-[#18181B]"
              >
                <EyeIcon open={showConfirm} />
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-gradient-to-b from-[#FF952E] to-[#FF7A1A] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(255,122,26,0.28)] transition hover:from-[#FF7A1A] hover:to-[#F06B0C] disabled:opacity-50"
          >
            {busy ? "Updating password..." : "Reset Password"}
          </button>
        </form>
      )}
    </div>
  );
}
