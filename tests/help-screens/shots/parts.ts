import type { ShotContext, ShotDefinition } from "../shots";

/** Parts To Approve. The demo may have no requested part: then the markers point at the empty list. */
const PATH = "/servicing/parts";

const empty = (c: ShotContext) =>
  c.page.getByText(c.label("servicing.queues.partsEmpty"), { exact: true });

export const partsShots: readonly ShotDefinition[] = [
  {
    article: "parts",
    id: "queue",
    path: () => PATH,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("heading", { level: 1, name: c.label("servicing.queues.partsTitle") }),
      },
      {
        n: 2,
        find: (c) => c.page.locator('li[data-testid="queue-row"]').first().or(empty(c)),
      },
      {
        n: 3,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("servicing.queues.approve"), exact: true })
            .first()
            .or(empty(c)),
      },
    ],
  },
];
