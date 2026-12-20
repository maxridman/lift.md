import type { ShotContext, ShotDefinition } from "../shots";

/** Stops To Confirm: both columns side by side (demo stops are confirmed and some still open). */
const PATH = "/servicing/idle-periods";

const column = ({ page }: ShotContext, id: "to-confirm" | "stopped-now") => page.locator(`#${id}`);
const emptyIn = (c: ShotContext, id: "to-confirm" | "stopped-now", key: string) =>
  column(c, id).getByText(c.label(key), { exact: true });
/** The first stop row on the page (a reported or a stopped-now one). */
const firstRow = (c: ShotContext) => c.page.locator('li[data-testid="queue-row"]').first();

export const stopsShots: readonly ShotDefinition[] = [
  {
    article: "stops",
    id: "queues",
    path: () => PATH,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("heading", { level: 1, name: c.label("servicing.queues.idleTitle") }),
      },
      { n: 2, find: (c) => column(c, "to-confirm").locator("h2") },
      {
        n: 3,
        // Confirm and Reject show only on a reported stop; else point at the empty list.
        find: (c) =>
          column(c, "to-confirm")
            .getByRole("button", { name: c.label("servicing.queues.confirm"), exact: true })
            .first()
            .or(emptyIn(c, "to-confirm", "servicing.queues.idleEmpty")),
      },
      { n: 4, find: (c) => column(c, "stopped-now").locator("h2") },
      { n: 5, find: (c) => firstRow(c) },
      { n: 6, find: (c) => c.page.getByRole("radiogroup").first() },
      {
        n: 7,
        find: (c) =>
          column(c, "stopped-now")
            .getByRole("button", { name: c.label("servicing.idle.backTitle"), exact: true })
            .first()
            .or(emptyIn(c, "stopped-now", "servicing.queues.openEmpty")),
      },
    ],
  },
];
