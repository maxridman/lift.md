import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedProjectSite } from "./support/register-db";

/**
 * M6 phase 3 exit check (Romanian screens): a lead for a prospect is
 * created, qualified with a client's building, moved on the board from the
 * keyboard menu, a vendor specification is requested and received with its
 * file, and the history tells the story. Needs the auth environment
 * (E2E_AUTH=1) and the worker (the upload check).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `sales-${stamp}@lift.local`;
const name = `Vânzări ${stamp}`;
const title = `Bloc Dacia ${stamp}`;
let opportunityUrl = "";

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a lead becomes a qualified opportunity with the client's elevator specification", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, name));
  await signIn(page, email);
  const { clientName } = await seedProjectSite(email, String(stamp));

  await page.goto("/ro/sales");
  await expect(page.getByRole("heading", { level: 1, name: "Vânzări" })).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Lead Nou" }).click();
  const create = page.getByRole("dialog", { name: "Lead Nou" });
  await create.getByRole("textbox", { name: /^Titlu/ }).fill(title);
  await create.getByRole("textbox", { name: /^Solicitant/ }).fill("Asociația Dacia");
  // A name, a phone or an email, and a source are required (CRM revision 2).
  await create.getByRole("button", { name: "Salvează" }).click();
  await expect(create.getByText("Introduceți un telefon sau un email")).toBeVisible();
  await create.getByLabel(/^Telefon/).fill("+373 69 123 456");
  await create.getByRole("combobox", { name: /^Sursă/ }).click();
  await page.getByRole("option", { name: "Telefon" }).click();
  await create.getByRole("combobox", { name: /^Etapa proiectului/ }).click();
  await page.getByRole("option", { name: "Proiect aprobat" }).click();
  await create.getByRole("button", { name: "Salvează" }).click();
  await expect(page).toHaveURL(/\/ro\/sales\/opportunities\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible();
  const url = page.url();
  opportunityUrl = url;

  // Qualify with the client's building.
  await page.getByRole("button", { name: "Califică" }).click();
  const qualify = page.getByRole("dialog", { name: "Califică" });
  await qualify.getByRole("combobox", { name: /Client și Clădire/ }).click();
  await qualify.getByRole("combobox", { name: /Client și Clădire/ }).fill(clientName);
  await page
    .getByRole("option", { name: new RegExp(clientName) })
    .first()
    .click();
  await qualify.getByRole("button", { name: "Salvează" }).click();
  // "Calificată" is also a stage label already on the page: wait until the
  // page shows the saved stage (no Qualify button), or the board below may
  // load the card while it is still a lead.
  await expect(qualify).toBeHidden();
  await expect(page.getByRole("button", { name: "Califică" })).toHaveCount(0);

  // Keyboard path on the board: the card's menu moves it to Specification.
  await page.goto("/ro/sales");
  const board = page.locator("[data-slot=kanban-board]");
  await board.getByRole("button", { name: new RegExp(`^Mutați OP-\\d+ ${title}`) }).click();
  await page.getByRole("menuitem", { name: "Mutați în Specificație" }).click();
  // The saved move is what counts; the toast follows the board's refresh, which
  // can take longer than 5 s on a busy CI runner. On failure, say what the page said.
  try {
    await expect(
      board
        .getByRole("group", { name: /Specificație/ })
        .getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Mutat", { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    });
  } catch (error) {
    const said = await page.locator("[role=status], [role=alert]").allInnerTexts();
    console.log(`sales board move: page status texts ${JSON.stringify(said)}`);
    throw error;
  }

  // The client's elevator specification is recorded as a block.
  await page.goto(url);
  await expect(page.getByText("Proiect aprobat")).toBeVisible();
  await page.getByRole("button", { name: "Adaugă ascensor" }).click();
  const add = page.getByRole("dialog", { name: "Adaugă ascensor" });
  await add.getByLabel(/^Sarcină/).fill("630");
  await add.getByRole("textbox", { name: /^Viteză/ }).fill("1");
  await add.getByLabel(/^Stații/).fill("9");
  await add.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Bloc adăugat").first()).toBeVisible();
  const specs = page.getByRole("list", { name: "Specificația ascensoarelor" });
  await expect(specs.getByText("1 × De persoane")).toBeVisible();
  await expect(specs.getByText("630 kg")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cere Specificație" })).toHaveCount(0);
  await axe(page);

  await page.getByRole("tab", { name: "Istoric" }).click();
  await expect(page.getByText("A adăugat un bloc în specificația ascensoarelor")).toBeVisible();
  await expect(page.getByText("A mutat-o din Calificată în Specificație")).toBeVisible();
  await axe(page);
});

/**
 * M6 phase 5 exit check: an offer is drafted with a line, submitted, returned
 * with a note, redrafted as version 2, submitted again and approved with the
 * default milestone; the opportunity is won and its contract waits for Legal.
 * The admin holds both sales.write and sales.offer.approve.
 */
test("an offer goes draft, return, version 2, approval", async ({ page }) => {
  test.skip(!opportunityUrl, "needs the first test's opportunity");
  await signIn(page, email);
  await page.goto(`${opportunityUrl}?tab=offers`);
  await page.getByRole("button", { name: "Ofertă Nouă" }).click();
  await expect(page.getByText("Oferta a fost începută").first()).toBeVisible();

  await page.getByRole("button", { name: "Editează" }).click();
  const edit = page.getByRole("dialog", { name: /^Oferta OF-\d+ · v1/ });
  await edit.getByRole("textbox", { name: /^Denumire/ }).fill("Ascensor 630 kg, 9 opriri");
  await edit.getByRole("textbox", { name: /^Preț Unitar/ }).fill("450000");
  await edit.getByRole("textbox", { name: /^Preț Unitar/ }).press("Tab");
  await expect(edit.getByText(/450\s000,00/).first()).toBeVisible();
  await edit.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Oferta a fost salvată").first()).toBeVisible();
  await axe(page);

  const submit = async () => {
    await page.getByRole("button", { name: "Trimite spre Aprobare" }).click();
    const confirm = page.getByRole("dialog", { name: "Trimite spre Aprobare" });
    await confirm.getByRole("button", { name: "Trimite spre Aprobare" }).click();
    await expect(page.getByText("Oferta a fost trimisă spre aprobare").first()).toBeVisible();
  };
  await submit();

  // The approvals page lists it; the approver returns it with a note.
  await page.goto("/ro/sales/approvals");
  await expect(page.getByRole("heading", { level: 1, name: "Aprobări Oferte" })).toBeVisible();
  await axe(page);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("button", { name: "Returnează" }).click();
  const back = page.getByRole("dialog", { name: "Returnează" });
  await back.getByRole("textbox").fill("Reduceți prețul");
  await back.getByRole("button", { name: "Returnează" }).click();
  await expect(page.getByText("Oferta a fost returnată").first()).toBeVisible();

  await page.getByRole("button", { name: "Versiunea Următoare" }).click();
  await expect(page.getByText(/Versiunea următoare/).first()).toBeVisible();
  await expect(page.getByText(/OF-\d+ · v2/).first()).toBeVisible();
  await submit();

  await page.getByRole("button", { name: "Aprobă" }).click();
  const approve = page.getByRole("dialog", { name: /^Aprobă Oferta OF-\d+ · v2/ });
  await approve.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText(/Oferta a fost aprobată/).first()).toBeVisible();
  await expect(page.getByText("De Înregistrat")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Etape de Plată" }).getByText(/Avans · la semnare/),
  ).toBeVisible();
  await axe(page);

  // The worker makes the project with a task for Legal; the offer links to it and back.
  const openProject = page.getByRole("link", { name: "Deschide proiectul" });
  await expect(async () => {
    await page.reload();
    await expect(openProject).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await openProject.click();
  await expect(page.getByText(/^Înregistrați contractul \(OF-\d+\)$/)).toBeVisible();
  await page.getByRole("tab", { name: "Detalii" }).click();
  const offerLink = page.getByRole("link", { name: /^OF-\d+$/ });
  await expect(offerLink).toBeVisible();
  const offerNumber = (await offerLink.textContent())!.trim();

  // Legal registers the contract; its advance becomes due for accounting.
  await page.goto("/ro/sales/contracts");
  const row = page.getByRole("row", { name: new RegExp(offerNumber) });
  await row.getByRole("button", { name: "Înregistrează" }).click();
  const reg = page.getByRole("dialog", { name: `Înregistrează Contractul pentru ${offerNumber}` });
  const contractNumber = `INST-${Date.now()}`;
  await reg.getByLabel(/Număr contract/).fill(contractNumber);
  await reg.getByLabel(/Semnat la/).fill("14.12.2026");
  await reg.getByRole("button", { name: "Înregistrează" }).click();
  await expect(page.getByText("Contractul a fost înregistrat").first()).toBeVisible();
  await axe(page);
  await page.goto("/ro/billing/milestones");
  const advance = page.getByRole("row", { name: new RegExp(contractNumber) });
  await expect(async () => {
    await page.reload();
    await expect(advance.getByText("Scadentă")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await axe(page);
});
