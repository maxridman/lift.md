import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Settings, as the Global Admin sees it. The Payroll group
 * needs an explicit payroll grant, which the demo admin lacks, so it is not
 * on the picture and has no marker.
 */
const group = ({ page }: ShotContext, id: string) =>
  page.locator(`main section[data-slot="card"][data-group="${id}"]`).first();

export const adminSettingsShots: readonly ShotDefinition[] = [
  {
    article: "admin-settings",
    id: "hub",
    path: () => "/admin/settings",
    markers: [
      { n: 1, find: (c) => group(c, "billing") },
      { n: 2, find: (c) => group(c, "bank") },
      { n: 3, find: (c) => group(c, "tenders") },
      { n: 4, find: (c) => group(c, "messages") },
      { n: 5, find: (c) => group(c, "system") },
    ],
  },
];
