"use client";

import dynamic from "next/dynamic";

import { useGuides } from "@/modules/help/ui/guide-provider";

import type { AssistantPanelProps } from "./assistant-panel";

/** Loaded on the first opening. */
const AssistantPanel = dynamic(() => import("./assistant-panel").then((m) => m.AssistantPanel), {
  ssr: false,
});

/** The panel where the guides are in reach: inside the shell's GuideProvider. */
export function AssistantDock(props: Omit<AssistantPanelProps, "onShow">) {
  const guides = useGuides();
  return <AssistantPanel {...props} onShow={(guide) => guides?.start(guide)} />;
}
