import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <ThunderLoadingBoundary variant="fullscreen">
      <main className="bg-thunder-mesh flex flex-1 items-center justify-center bg-[#09090B] p-6">
        <div className="w-full max-w-sm rounded-2xl border border-[#27272A] bg-[#141418]/95 p-6 shadow-2xl">
          <h1 className="text-xl font-semibold text-[#F4F4F5]">Thunder</h1>
          <p className="mb-6 text-sm text-[#A1A1AA]">Influencer management for your agency</p>
          <LoginForm />
        </div>
      </main>
    </ThunderLoadingBoundary>
  );
}
