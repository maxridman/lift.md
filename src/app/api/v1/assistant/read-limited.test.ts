import { expect, it } from "vitest";

import { readLimited } from "./read-limited";

const post = (body: BodyInit | null, headers?: Record<string, string>) =>
  new Request("https://crm.test/x", {
    method: "POST",
    body,
    headers,
    duplex: "half",
  } as RequestInit);

it("reads a body up to the limit", async () => {
  expect(await readLimited(post(new Uint8Array([1, 2, 3])), 3)).toEqual(new Uint8Array([1, 2, 3]));
  expect(await readLimited(post(null), 3)).toEqual(new Uint8Array());
});

it("stops at the limit, whatever the length header says", async () => {
  expect(await readLimited(post(new Uint8Array(4)), 3)).toBeNull();
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1;
      controller.enqueue(new Uint8Array(10));
    },
  });
  expect(await readLimited(post(endless), 25)).toBeNull();
  expect(sent).toBeLessThan(10);
});
