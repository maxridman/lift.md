import { createZxingQrReader } from "@/integrations/zxing/qr";
import type { QrReader } from "@/modules/telegram";

/**
 * Reads photographed QR stickers (bot v2, ADR-091). Worker only, so the
 * WebAssembly decoder never enters the web app's bundle; needs no settings.
 */
export function qrReader(): QrReader {
  return createZxingQrReader();
}
