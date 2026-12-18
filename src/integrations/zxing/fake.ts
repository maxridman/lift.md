/** Fake for the telegram `QrReader` port: answers the codes a test queued for the next photo. */
export function createFakeQrReader() {
  const answers: (string[] | Error)[] = [];
  let reads = 0;
  return {
    get reads() {
      return reads;
    },
    answer(...codes: string[]) {
      answers.push(codes);
    },
    fail(error = new Error("unreadable")) {
      answers.push(error);
    },
    async read(): Promise<string[]> {
      reads += 1;
      const next = answers.shift() ?? [];
      if (next instanceof Error) throw next;
      return next;
    },
  };
}
