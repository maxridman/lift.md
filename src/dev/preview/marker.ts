import { PREVIEW_MARKER } from "@/platform/preview/marker";

/**
 * Every preview fixture module re-exports this so CI can detect preview code
 * in a production build (ADR-030).
 */
export const previewMarker = PREVIEW_MARKER;
