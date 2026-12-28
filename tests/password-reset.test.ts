import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  generateSixDigitOtp,
  hashOtp,
  normalizeResetEmail,
  signResetSessionToken,
  verifyOtpHash,
  verifyResetSessionToken,
} from "@/lib/auth/password-reset";

describe("password-reset helpers", () => {
  it("normalizes emails consistently", () => {
    expect(normalizeResetEmail("  Brito.Jaison@Agency.COM ")).toBe("brito.jaison@agency.com");
  });

  it("generates 6-digit numeric OTPs in [100000, 999999]", () => {
    for (let i = 0; i < 20; i++) {
      const otp = generateSixDigitOtp();
      expect(otp).toMatch(/^\d{6}$/);
      expect(Number(otp)).toBeGreaterThanOrEqual(100000);
      expect(Number(otp)).toBeLessThanOrEqual(999999);
    }
  });

  it("hashes and verifies OTPs bound to email", () => {
    const hash = hashOtp("User@Example.com", "482910");
    expect(hash).not.toContain("482910");
    expect(verifyOtpHash("user@example.com", "482910", hash)).toBe(true);
    expect(verifyOtpHash("user@example.com", "000000", hash)).toBe(false);
    expect(verifyOtpHash("other@example.com", "482910", hash)).toBe(false);
  });

  it("signs and verifies reset session tokens", () => {
    const token = signResetSessionToken({ otpId: "otp-123", email: "User@Example.com" });
    const result = verifyResetSessionToken(token);
    expect(result).toEqual({ valid: true, otpId: "otp-123", email: "user@example.com" });
    expect(verifyResetSessionToken(`${token}tampered`).valid).toBe(false);
  });
});
