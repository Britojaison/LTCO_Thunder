import { AppHeader } from "./app-header";

const contentWidth = "mx-auto w-full max-w-[1664px] px-4 md:px-8";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#ffffff] text-slate-900 antialiased">
      <div className="app-topbar sticky top-0 z-50 w-full pt-1">
        <AppHeader />
      </div>
      <main className={`app-main relative flex flex-1 flex-col overflow-x-clip bg-transparent pb-8 pt-6 ${contentWidth}`}>
        {children}
      </main>
    </div>
  );
}
