import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <ThunderLoadingBoundary variant="fullscreen">
      <main className="flex flex-1 items-center justify-center bg-transparent p-6">
        <div className="w-full max-w-sm rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-[#18181B]">Thunder</h1>
          <p className="mb-6 text-sm text-[#71717A]">Influencer management for your agency</p>
          <LoginForm />
        </div>
      </main>
    </ThunderLoadingBoundary>
  );
}
