"use client";

import dynamic from "next/dynamic";

/** Loaded on the first call. */
export const CallDock = dynamic(() => import("./call-panel").then((m) => m.CallPanel), {
  ssr: false,
});
