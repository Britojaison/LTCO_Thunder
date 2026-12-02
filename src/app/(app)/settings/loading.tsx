import { ThunderLoader } from "@/components/ui/thunder-loader";

export default function Loading() {
  return (
    <ThunderLoader
      variant="page"
      className="flex min-h-[60vh] w-full flex-col items-center justify-center"
    />
  );
}
