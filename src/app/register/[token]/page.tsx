import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { registrationFormInfo } from "@/lib/services/workspaces";
import { RegisterForm } from "./register-form";

export const metadata = { title: "Creator registration", robots: { index: false } };

export default function RegisterPage({ params }: PageProps<"/register/[token]">) {
  return (
    <main className="bg-thunder-mesh flex flex-1 justify-center p-4 sm:p-8">
      <div className="glass-card w-full max-w-xl p-6">
        <ThunderLoadingBoundary className="min-h-48">
          <Form params={params} />
        </ThunderLoadingBoundary>
      </div>
    </main>
  );
}

async function Form({ params }: { params: PageProps<"/register/[token]">["params"] }) {
  const { token } = await params;
  if (!/^[a-f0-9]{32}$/.test(token)) notFound();
  const agency = await registrationFormInfo(await createClient(), token);
  if (!agency) notFound();
  return (
    <>
      <h1 className="text-xl font-semibold">Work with {agency}</h1>
      <p className="mb-6 text-sm text-zinc-500">Share your details and we’ll get in touch when a brand campaign fits you.</p>
      <RegisterForm token={token} agency={agency} />
    </>
  );
}
