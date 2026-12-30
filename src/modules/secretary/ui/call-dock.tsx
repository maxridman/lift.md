"use client";

import dynamic from "next/dynamic";

const load = () => import("./call-panel").then((m) => m.CallPanel);

/** As the finger goes down: Safari picks the earpiece only while the tap is fresh. */
export const preloadCall = () => void load().catch(() => undefined);

/** Loaded on the first call. */
export const CallDock = dynamic(load, {
  ssr: false,
});
