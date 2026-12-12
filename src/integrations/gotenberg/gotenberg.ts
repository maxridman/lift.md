/**
 * Gotenberg adapter for the documents `PdfRenderer` port (structural:
 * integrations import no module). Gotenberg runs on the internal network
 * only; the HTML is sent as `index.html` and must not load anything else.
 * Only src/composition imports this file.
 */
const MAX_PDF_BYTES = 30 * 1024 * 1024;

export function createGotenbergRenderer(options: { url: string; timeoutMs?: number }): {
  render(html: string, options: { paper: "A4" }): Promise<Uint8Array>;
} {
  const endpoint = new URL("/forms/chromium/convert/html", options.url);
  return {
    async render(html) {
      const form = new FormData();
      form.set("files", new Blob([html], { type: "text/html" }), "index.html");
      // The page sets its own @page size (A4) and margins.
      form.set("preferCssPageSize", "true");
      form.set("printBackground", "true");
      form.set("marginTop", "0");
      form.set("marginBottom", "0");
      form.set("marginLeft", "0");
      form.set("marginRight", "0");
      const response = await fetch(endpoint, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      if (!response.ok) {
        // The body may echo the HTML; keep it out of errors and logs.
        throw new Error(`Gotenberg answered ${response.status}`);
      }
      const length = Number(response.headers.get("content-length") ?? 0);
      if (length > MAX_PDF_BYTES) throw new Error("Gotenberg PDF too large");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > MAX_PDF_BYTES) throw new Error("Gotenberg PDF too large");
      if (!isPdf(bytes)) throw new Error("Gotenberg did not return a PDF");
      return bytes;
    },
  };
}

function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 // %PDF
  );
}
