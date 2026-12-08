import { RouteOverlayLoader } from "@/components/ui/route-overlay-loader";

export default function Loading() {
  return <RouteOverlayLoader isVisible progress={15} autoCreep stage="Checking workspace..." />;
}
