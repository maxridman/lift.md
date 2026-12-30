import type { MetadataRoute } from "next";

import { brand } from "@/ui/brand";

/**
 * The web app manifest (ADR-066): "Add to home screen" opens the user's own home in their language (`/start`: field roles get the field home, the office the CRM, Max 2026-12-19)
 * full screen. The service worker (`public/sw.js`, ADR-119) only shows push
 * notifications: the app needs the network (no offline mode).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: brand.tabName,
    short_name: brand.appName,
    description: brand.productName,
    start_url: "/ro/start",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: brand.pageHex,
    theme_color: brand.chromeHex,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
