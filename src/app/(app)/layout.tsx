import { AppHeader } from "./app-header";
import { AppShellFrame } from "./app-shell-frame";
import { RemindersProvider } from "@/components/reminders/reminders-provider";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-transparent text-[#1C2430] antialiased">
      <RemindersProvider>
        <AppShellFrame header={<AppHeader />}>
          {children}
        </AppShellFrame>
      </RemindersProvider>
    </div>
  );
}
