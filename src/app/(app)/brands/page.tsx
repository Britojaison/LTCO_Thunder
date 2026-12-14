import { Suspense } from "react";
import { StagePending, ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { listBrands } from "@/lib/services/brands";
import { signedUrls } from "@/lib/services/storage";
import { btnPrimary, Card } from "@/components/ui";

export const metadata = { title: "Brands" };

export default function BrandsPage() {
  return (
    <section className="-mt-[10px] space-y-5">
      <div className="flex w-full flex-wrap items-center justify-between gap-4">
        <Link href="/brands/new" className={btnPrimary}>
          Add brand <span aria-hidden="true" className="ml-1.5 text-lg leading-none">+</span>
        </Link>
        <h1 className="font-display text-[clamp(2rem,2.8vw,2.5rem)] leading-[0.88] tracking-[0.01em] uppercase text-zinc-100">
          Brands
        </h1>
      </div>
      <ThunderLoadingBoundary message="Checking workspace...">
        <BrandsGate />
      </ThunderLoadingBoundary>
    </section>
  );
}

async function BrandsGate() {
  const auth = await requireWorkspace();
  return (
    <Suspense fallback={<StagePending value={45} label="Loading brands..." />}>
      <BrandsPrimary auth={auth} />
    </Suspense>
  );
}

async function BrandsPrimary({ auth }: { auth: Awaited<ReturnType<typeof requireWorkspace>> }) {
  const { db, workspace } = auth;
  let brands: Awaited<ReturnType<typeof listBrands>> = [];
  try {
    brands = await listBrands(db, workspace.id);
  } catch {
    brands = [];
  }
  return (
    <Suspense fallback={<StagePending value={80} label="Loading brand logos..." />}>
      <BrandList auth={auth} brands={brands} />
    </Suspense>
  );
}

async function BrandList({
  auth,
  brands,
}: {
  auth: Awaited<ReturnType<typeof requireWorkspace>>;
  brands: Awaited<ReturnType<typeof listBrands>>;
}) {
  const { db } = auth;
  const logos = await signedUrls(db, brands.map((b) => b.logo_path)).catch(() => ({} as Record<string, string>));
  if (!brands.length) return <Card><p className="text-sm text-zinc-600">No brands yet. Add your first client brand to start a campaign.</p></Card>;
  return (
    <div className="flex w-full max-w-[440px] flex-col gap-3.5">
      {brands.map((b) => (
        <Link key={b.id} href={`/brands/${b.id}`} data-animate="card" className="glass-card glass-interactive flex items-center gap-3.5 p-4">
          {b.logo_path && logos[b.logo_path] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logos[b.logo_path]} alt="" className="h-12 w-12 shrink-0 rounded-xl object-contain" />
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.08] text-lg font-semibold text-zinc-200">{b.name.charAt(0)}</span>
          )}
          <span className="min-w-0">
            <span className="block truncate font-medium text-zinc-100">{b.name}</span>
            <span className="block text-xs text-zinc-400">
              {[b.category, `${b.campaigns.total} campaign${b.campaigns.total === 1 ? "" : "s"}`, b.campaigns.live ? `${b.campaigns.live} live` : ""].filter(Boolean).join(" · ")}
            </span>
          </span>
        </Link>
      ))}
    </div>
  );
}
