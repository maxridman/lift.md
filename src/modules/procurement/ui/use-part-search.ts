"use client";

import { useRouter } from "next/navigation";

import type { PartSearchView } from "../service/part-search";
import { useJob } from "./use-job";

/** A search, asked for again until it is finished. */
export function usePartSearch(started: PartSearchView) {
  const router = useRouter();
  const { job, tired, lookAgain } = useJob(
    started,
    `/api/v1/procurement/part-searches/${started.id}`,
    () => router.refresh(),
  );
  // A search shared with another request keeps the item it was opened for here.
  const search = { ...job, requestId: started.requestId, lineId: started.lineId };
  return { search, tired, lookAgain };
}
