import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata = { title: "Reset Password" };

export default function ForgotPasswordPage() {
  return (
    <ThunderLoadingBoundary variant="fullscreen">
      <main className="flex flex-1 items-center justify-center bg-transparent p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-7 shadow-sm">
          <ForgotPasswordForm />
        </div>
      </main>
    </ThunderLoadingBoundary>
  );
}
