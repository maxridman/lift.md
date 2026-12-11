import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isPreviewEnabled } from "@/platform/preview/preview";

/** Second guard behind pageExtensions (ADR-030): never serve preview without the flag. */
export default function PreviewLayout({ children }: { children: ReactNode }) {
  if (!isPreviewEnabled(process.env)) notFound();
  return children;
}
