// Placeholder shown while the editor loads.

import { LoadingScreen, Skeleton } from "@/ui/Skeleton/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen className="mx-auto flex w-full max-w-xl flex-col items-center gap-6 px-4 py-(--space-section)">
      <Skeleton className="h-9 w-2/3" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="h-48 w-full rounded-3xl" />
    </LoadingScreen>
  );
}
