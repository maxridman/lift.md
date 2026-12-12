/** Fake for the documents `PdfRenderer` port: keeps the HTML it was given and returns a tiny PDF. */
export function createFakePdfRenderer(): {
  rendered: string[];
  render(html: string, options: { paper: "A4" }): Promise<Uint8Array>;
  failNext(): void;
} {
  const rendered: string[] = [];
  let fail = false;
  return {
    rendered,
    failNext() {
      fail = true;
    },
    async render(html) {
      if (fail) {
        fail = false;
        throw new Error("renderer unavailable");
      }
      rendered.push(html);
      return new TextEncoder().encode("%PDF-1.7\n% fake\n%%EOF\n");
    },
  };
}
