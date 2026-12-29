import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { addPrivateFile, freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Files with the folder tree (ADR-111), in Romanian: one row above the list
 * and no tabs, folders made, opened from the tree and found by name, and help
 * behind the `?` button. Rights and other people's My Files are covered by
 * integration `files.test.ts`.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `files-${stamp}@lift.local`;
const top = `Contracte ${stamp}`;
const inner = `Anexe ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function newFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Dosar Nou" }).click();
  // Not by role alone: the toast that follows is a dialog too.
  const form = page.locator('[data-slot="drawer"]');
  await form.getByRole("textbox").fill(name);
  await form.getByRole("textbox").press("Enter");
  await expect(form).toBeHidden();
}

test("folders open from the tree, are found by name, and help sits behind a button", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Files ${stamp}`));
  await signIn(page, email);

  await page.goto("/ro/files/shared");
  await expect(page.getByRole("heading", { level: 1, name: "Fișiere Comune" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await newFolder(page, top);

  const tree = page.getByRole("navigation", { name: "Dosare" });
  await tree.getByRole("link", { name: top }).click();
  await expect(page.getByRole("heading", { level: 1, name: top })).toBeVisible();
  await newFolder(page, inner);
  await expect(tree.getByRole("link", { name: inner })).toBeVisible();
  await axe(page);

  // From My Files the branch is closed: its arrow loads the folders.
  await tree.getByRole("link", { name: "Fișierele Mele" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fișierele Mele" })).toBeVisible();
  await expect(tree.getByRole("link", { name: inner })).toHaveCount(0);
  await tree.getByRole("button", { name: `Dosarele din ${top}` }).click();
  await expect(tree.getByRole("link", { name: inner })).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Căutați în fișiere" });
  await search.fill(inner.toLowerCase());
  await search.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /^Căutare/ })).toBeVisible();
  const found = page.getByRole("list", { name: "Dosare și fișiere" });
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Pictograme" }).click();
  await axe(page);
  await found.getByRole("link", { name: inner }).click();
  await expect(page.getByRole("heading", { level: 1, name: inner })).toBeVisible();

  await page.getByRole("button", { name: "Ajutor" }).click();
  await expect(page).toHaveURL(/help=1/);
  await page.getByRole("button", { name: "Înapoi: Fișiere" }).click();
  await expect(page.getByRole("heading", { level: 1, name: inner })).toBeVisible();
});

test("files can be dropped on the empty space under a short list", async ({ page }) => {
  await signIn(page, email);
  await page.goto("/ro/files/my");
  await expect(page.getByRole("heading", { level: 1, name: "Fișierele Mele" })).toBeVisible();

  // The point just above the bottom of the window, far under the list.
  const drag = (type: "dragenter" | "dragover" | "drop") =>
    page.evaluate((name) => {
      const box = document.querySelector("main")!.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = window.innerHeight - 8;
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["%PDF-1.4"], "act.pdf", { type: "application/pdf" }));
      const event = new DragEvent(name, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer,
      });
      document.elementFromPoint(x, y)!.dispatchEvent(event);
    }, type);

  await drag("dragenter");
  await drag("dragover");
  await expect(page.getByRole("status").filter({ hasText: "Fișierele Mele" })).toBeInViewport();
  await drag("drop");
  await expect(page.getByRole("dialog", { name: "Încarcă" })).toBeVisible();
});

test("a PDF opens in the page, drawn by the CRM's own viewer", async ({ page }) => {
  await signIn(page, email);
  await page.goto("/ro/files/my");
  const folder = `Acte ${stamp}`;
  await newFolder(page, folder);
  const name = `act-${stamp}.pdf`;
  await addPrivateFile(email, folder, name);
  // The file is a database row only: the document itself comes from here.
  const pdf =
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
    "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" +
    "trailer<</Root 1 0 R>>\n%%EOF";
  await page.route("**/api/v1/files/entries/*?view=1", (route) =>
    route.fulfill({ contentType: "application/pdf", body: pdf }),
  );

  const list = page.getByRole("list", { name: "Dosare și fișiere" });
  await list.getByRole("link", { name: folder }).click();
  await list.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog.locator("canvas")).toBeVisible();
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a deleted folder comes back from the bin", async ({ page }) => {
  await signIn(page, email);
  await page.goto("/ro/files/my");
  const name = `Vechi ${stamp}`;
  await newFolder(page, name);
  await page.getByRole("button", { name: `Acțiuni pentru ${name}` }).click();
  await page.getByRole("menuitem", { name: "Șterge" }).click();
  await expect(page.getByText(/din Coș timp de 30 de zile/)).toBeVisible();
  await page.getByRole("button", { name: "Șterge", exact: true }).click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Dosare" }).getByRole("link", { name: "Coș" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Coș" })).toBeVisible();
  const bin = page.getByRole("list", { name: "Dosare și fișiere șterse" });
  await expect(bin.getByRole("listitem").filter({ hasText: name })).toContainText(
    "30 de zile rămase",
  );
  await axe(page);
  await bin.getByRole("button", { name: `Restabilește ${name}` }).click();
  await expect(bin.getByText(name)).toHaveCount(0);
  await page.goto("/ro/files/my");
  await expect(
    page.getByRole("list", { name: "Dosare și fișiere" }).getByRole("link", { name }),
  ).toBeVisible();
});

test("an external link opens with its password only, in three languages, until it is closed", async ({
  page,
  browser,
}) => {
  await signIn(page, email);
  await page.goto("/ro/files/my");
  const name = `Desene ${stamp}`;
  await newFolder(page, name);
  await addPrivateFile(email, name, `plan-${stamp}.pdf`);
  await page.getByRole("button", { name: `Acțiuni pentru ${name}` }).click();
  await page.getByRole("menuitem", { name: "Link Extern" }).click();
  const form = page.getByRole("dialog", { name: `Link către ${name}` });
  await form.getByLabel(/^Pentru Cine/).fill("Notar");
  await axe(page);
  await form.getByRole("button", { name: "Creează Linkul" }).click();
  const ready = page.getByRole("dialog", { name: "Linkul este gata" });
  const address = await ready.getByRole("textbox", { name: "Link", exact: true }).inputValue();
  const password = await ready.getByRole("textbox", { name: "Parola" }).inputValue();
  await axe(page);
  await ready.getByRole("link", { name: "Linkurile Mele" }).click();
  const links = page.getByRole("list", { name: "Linkuri", exact: true });
  await expect(links.getByRole("listitem").filter({ hasText: name })).toContainText("Funcționează");
  await axe(page);

  const languages = [
    { code: "ro", open: "Deschide", wrong: "Parola este greșită", download: "Descarcă" },
    { code: "ru", open: "Открыть", wrong: "Неверный пароль", download: "Скачать" },
    { code: "en", open: "Open", wrong: "The password is wrong", download: "Download" },
  ];
  const visitor = await (await browser.newContext()).newPage();
  for (const l of languages) {
    await visitor.context().clearCookies();
    const path = new URL(address).pathname.replace(/^\/ro\//, `/${l.code}/`);
    const response = await visitor.goto(path);
    expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response!.headers()["x-robots-tag"]).toContain("noindex");
    // Still here: no sign-in page, and nothing said about what is behind the password.
    expect(new URL(visitor.url()).pathname).toBe(path);
    expect(await visitor.content()).not.toContain(name);
    const field = visitor.locator('input[name="password"]');
    await field.fill("not the password");
    await visitor.getByRole("button", { name: l.open, exact: true }).click();
    await expect(visitor.getByText(l.wrong)).toBeVisible();
    await axe(visitor);
    await field.fill(password);
    await visitor.getByRole("button", { name: l.open, exact: true }).click();
    await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();
    await axe(visitor);
    const file = visitor.getByRole("link", { name: `${l.download} plan-${stamp}.pdf` });
    const download = await visitor.request.get((await file.getAttribute("href"))!, {
      maxRedirects: 0,
    });
    expect(download.status()).toBe(303);
    expect(download.headers()["location"]).toContain("X-Amz-Expires=300");
  }

  await page.reload();
  const row = links.getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText("3 descărcări");
  await row.getByRole("button", { name: `Închide linkul către ${name}` }).click();
  await page.getByRole("button", { name: "Închide Linkul" }).click();
  await expect(row).toContainText("Închis");
  await visitor.reload();
  await expect(visitor.getByText("This link doesn't work")).toBeVisible();
  await visitor.context().close();
});

test("on a phone the tree opens in a drawer and closes on the chosen folder", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, email);
  await page.goto("/ro/files/my");
  await expect(page.getByRole("navigation", { name: "Dosare" })).toBeHidden();
  await page.getByRole("button", { name: "Dosare", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Dosare" });
  await axe(page);
  await drawer.getByRole("link", { name: top }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: top })).toBeVisible();
});
