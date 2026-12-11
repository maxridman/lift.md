/**
 * Embedded in every preview fixture module (via src/dev/preview/marker.ts) so
 * CI can prove a production build contains none of them (ADR-030). Import it
 * only from dev-only code and from the build check.
 */
export const PREVIEW_MARKER = "__LIFT_PREVIEW_FIXTURE_7Q2K__";
