import { redirect } from "next/navigation";

export default async function BotRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const install = sp.install === "1" ? "?install=1" : "";
  redirect(`/mobile/bot${install}`);
}
