import type { Metadata } from "next";
import { ThunderBotInstallClient } from "./install-client";

export const metadata: Metadata = {
  title: "Install Thunder Bot",
  description: "Install Thunder Bot as a standalone app.",
};

export default function MobileInstallPage() {
  return <ThunderBotInstallClient />;
}
