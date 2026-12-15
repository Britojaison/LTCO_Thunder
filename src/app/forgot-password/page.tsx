import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata = { title: "Reset Password" };

export default function ForgotPasswordPage() {
  return (
    <ThunderLoadingBoundary variant="fullscreen">
      <main className="flex flex-1 items-center justify-center bg-[#0B0C0E] p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#262830] bg-[#141518] p-7 shadow-2xl">
          <ForgotPasswordForm />
        </div>
      </main>
    </ThunderLoadingBoundary>
  );
}
