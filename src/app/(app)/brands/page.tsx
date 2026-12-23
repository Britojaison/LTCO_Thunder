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
        <h1 className="font-display text-[clamp(2rem,2.8vw,2.5rem)] font-bold leading-[0.92] tracking-[-0.015em] text-[#18181B]">
          Brands
        </h1>
        <Link href="/brands/new" className={btnPrimary}>
          Add brand <span aria-hidden="true" className="ml-1.5 text-lg leading-none">+</span>
        </Link>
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
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {brands.map((b) => (
        <Link
          key={b.id}
          href={`/brands/${b.id}`}
          data-animate="card"
          className="group flex flex-col justify-between rounded-2xl border border-[#E7E2D8] bg-[#FFFDF9] p-5 shadow-[0_1px_3px_rgba(24,24,27,0.05),0_4px_12px_rgba(24,24,27,0.04)] transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-[#D6CFC2] hover:shadow-[0_8px_20px_rgba(24,24,27,0.08)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              {b.logo_path && logos[b.logo_path] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logos[b.logo_path]}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded-xl border border-[#E4E4E7] bg-white object-contain p-1"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] text-lg font-semibold text-[#18181B]">
                  {b.name.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-[#18181B] transition-colors group-hover:text-[#FF7A1A]">
                  {b.name}
                </h2>
                <p className="mt-0.5 truncate text-xs font-normal text-[#64748B]">
                  {b.category || "Uncategorized"}
                </p>
              </div>
            </div>

            <svg
              className="mt-1 h-4 w-4 shrink-0 text-[#64748B] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#FF7A1A]"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3.5 8h9" />
              <path d="m8.5 4 4 4-4 4" />
            </svg>
          </div>

          <dl className="mt-4 flex items-center gap-6 border-t border-[#E7E2D8]/80 pt-3.5">
            <div>
              <dd className="text-base font-bold tabular-nums text-[#18181B]">
                {b.campaigns.total}
              </dd>
              <dt className="text-xs font-normal text-[#64748B]">
                Total campaign{b.campaigns.total === 1 ? "" : "s"}
              </dt>
            </div>
            <div>
              <dd
                className={`text-base font-bold tabular-nums ${
                  b.campaigns.live > 0 ? "text-[#047857]" : "text-[#18181B]"
                }`}
              >
                {b.campaigns.live}
              </dd>
              <dt className="text-xs font-normal text-[#64748B]">
                Active
              </dt>
            </div>
          </dl>
        </Link>
      ))}
    </div>
  );
}
