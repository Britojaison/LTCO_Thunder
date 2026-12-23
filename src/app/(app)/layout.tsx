import { AppHeader } from "./app-header";

const contentWidth = "mx-auto w-full max-w-[1664px] px-4 md:px-[34px]";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-transparent text-[#18181B] antialiased">
      <div className={`app-topbar sticky top-4 z-50 mt-4 ${contentWidth}`}>
        <AppHeader />
      </div>
      <main className={`app-main relative z-10 flex flex-1 flex-col overflow-x-clip bg-transparent pb-10 pt-[30px] ${contentWidth}`}>
        {children}
      </main>
    </div>
  );
}
