import type { MetadataRoute } from "next";

import { brand } from "@/ui/brand";

/**
 * The web app manifest (ADR-066): "Add to home screen" opens the field home
 * full screen. No service worker: the app needs the network (no offline mode).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: brand.appName,
    short_name: brand.appName,
    description: brand.productName,
    start_url: "/ro/m",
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
