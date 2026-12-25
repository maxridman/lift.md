import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { HELP_ARTICLES } from "../../src/modules/help/articles";
import type { HelpArticle, HelpLocale } from "../../src/modules/help/engine/article";
import { GUIDE_TARGETS, type HelpGuide } from "../../src/modules/help/engine/guide";
import { ibanCheckDigits } from "../../src/platform/iban";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import {
  ensureCompanyProfile,
  seedBillableContract,
  seedFieldReports,
  seedServicedElevator,
} from "./support/register-db";

/**
 * On-screen guides (ADR-105 step 1): every guide is played to its last step on
 * the demo data, so a guide that points at nothing fails before a person sees
 * it. The player never presses a button that changes data: the test does, as
 * the person would. Needs the demo seed (`pnpm db:seed`) and the worker.
 * GUIDE_LOCALES picks the languages: Romanian on a pull request, all on main.
 */
test.skip(!process.env.E2E_GUIDES, "only through pnpm test:guides (demo data and the worker)");
test.use({ actionTimeout: 15_000 });

const LOCALES = (process.env.GUIDE_LOCALES ?? "ro").split(",") as HelpLocale[];
const stamp = Date.now();
const email = `guides-${stamp}@lift.local`;
const STATE = join(tmpdir(), `guides-${stamp}.json`);

const byId = new Map<string, { article: HelpArticle; guide: HelpGuide }>(
  HELP_ARTICLES.flatMap((article) =>
    (article.guides ?? []).map((guide) => [guide.id, { article, guide }] as const),
  ),
);

const bubble = (page: Page) => page.getByTestId("guide-bubble");
const control = (page: Page, id: string) =>
  page.locator(`[data-guide="${id}"]`).locator("visible=true").first();
const stepShown = async (page: Page) =>
  (await bubble(page).count()) ? bubble(page).getAttribute("data-guide-step") : null;
const primary = (page: Page) => bubble(page).locator("[data-guide-focus]");

type Act = (target: Locator, page: Page) => Promise<void>;

/** Presses "Show me on screen" in the guide's article in the help centre, as a reader would. */
async function press(page: Page, id: string, locale: HelpLocale) {
  const { article, guide } = byId.get(id)!;
  await page.goto(`/${locale}/help/${article.id}`);
  const title = article.text[locale].howTo[guide.howTo]!.title;
  const show = page.getByTestId(`guide-${id}`);
  const fold = page.locator("summary", { hasText: title });
  if (!(await fold.evaluate((el) => (el.parentElement as HTMLDetailsElement).open)))
    await fold.click();
  await show.click();
}

async function start(page: Page, id: string, locale: HelpLocale) {
  await press(page, id, locale);
  // It starts on another page: the bubble links there.
  await expect(bubble(page)).toHaveAttribute("data-guide-state", "elsewhere");
  await primary(page).click();
}

/** Plays a guide step by step; `acts` says what the person does at a control. */
async function play(page: Page, id: string, locale: HelpLocale, acts: Record<string, Act> = {}) {
  const { article, guide } = byId.get(id)!;
  const written = article.text[locale].howTo[guide.howTo]!.steps;
  await start(page, id, locale);
  for (const [i, step] of guide.steps.entries()) {
    if (!step.target) continue;
    const at = page.locator(`[data-testid="guide-bubble"][data-guide-step="${i}"]`);
    if (step.optional) {
      // Shown, or passed over: wait for this step's bubble or a later one's.
      await expect
        .poll(async () => Number((await stepShown(page)) ?? -1), { timeout: 15_000 })
        .toBeGreaterThanOrEqual(i);
      if ((await stepShown(page)) !== String(i)) continue;
    }
    // The worker checks a bank statement first, so a control may come late.
    await expect(at, `${id}, step ${i + 1}`).toHaveAttribute("data-guide-state", "shown", {
      timeout: 30_000,
    });
    await expect(at).toContainText(written[step.textStep]!);
    await expect(page.getByTestId("guide-cursor")).toBeVisible();
    const target = control(page, step.target);
    const kind = step.look ? "look" : GUIDE_TARGETS[step.target];
    const act = acts[step.target];
    if (act) await act(target, page);
    if (kind === "choose" && !act) {
      const row = target.locator("a[data-row-link]").locator("visible=true").first();
      await ((await row.count()) ? row : target).click();
    } else if (kind === "commit" && !act) await target.click();
    else if (kind === "look" || kind === "fill" || kind === "open") await primary(page).click();
  }
  await expect(bubble(page)).toHaveCount(0, { timeout: 15_000 });
}

const fill =
  (value: string): Act =>
  (target) =>
    target.locator("input, textarea").first().fill(value);
const pickFirst: Act = async (target, page) => {
  await target.locator('[role="combobox"], button').first().click();
  await page.getByRole("option").first().click();
};
const row =
  (n: number): Act =>
  (target) =>
    target.locator("a[data-row-link]").locator("visible=true").nth(n).click();

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Guides ${stamp}`));
  await signIn(page, email);
  await ensureCompanyProfile(email);
  await page.context().storageState({ path: STATE });
  await page.close();
});

for (const [n, locale] of LOCALES.entries()) {
  test.describe(`guides in ${locale}`, () => {
    test.use({ storageState: STATE });
    test.setTimeout(120_000);

    test("billing: generate, change an amount, approve", async ({ page }) => {
      // Last month: this month's stops and parts still wait in the queues, so it can't be
      // approved. Each language bills a contract of its own, so there is always a draft.
      const tag = `GB${n}${String(stamp).slice(-5)}`;
      await seedBillableContract(email, tag, 50_000);
      const month = { "table.billing-periods": row(1) };
      await play(page, "generate-statements", locale, month);
      await play(page, "change-amount", locale, {
        ...month,
        "table.billing-review": (target) =>
          target.locator("tr", { hasText: tag }).locator("a[data-row-link]").click(),
        "line-amount.amountBani": fill("123,00"),
        "line-amount.reason": fill("Verificare ghid"),
      });
      await play(page, "approve-statements", locale, month);
    });

    test("servicing: a stop, back in service, a part", async ({ page }) => {
      const tag = `G${n}${String(stamp).slice(-5)}`;
      const { elevatorId, internalCode } = await seedServicedElevator(email, tag);
      await seedFieldReports(email, elevatorId);
      await play(page, "confirm-stop", locale, {
        // Saved at once: choosing the other state is the person's press.
        "stops.state": (t) => t.getByRole("radio").nth(1).click(),
      });
      // Its own stop: another one may already have its return planned, and refuses this day.
      await play(page, "back-in-service", locale, {
        "stops.back": (_first, p) =>
          p
            .getByRole("listitem")
            .filter({ hasText: internalCode })
            .locator('[data-guide="stops.back"]')
            .click(),
      });
      await play(page, "approve-part", locale, { "approve-part.unitPriceBani": fill("350,00") });
    });

    test("register: a client, a building and an elevator", async ({ page }) => {
      await play(page, "add-client", locale, {
        "create-client.legalAddress": async (target, p) => {
          await p
            .locator('[data-guide="create-client.legalName"] input')
            .fill(`Ghid ${stamp} ${n}`);
          await target.locator("input").fill("str. Dacia 7, Chișinău");
        },
      });
      await expect(page).toHaveURL(/\/register\/clients\/[0-9a-f-]{36}/);
      await play(page, "add-elevator", locale, {
        "add-building.submit": async (target, p) => {
          await p.locator('[data-guide="add-building.addressLine"] input').fill(`str. Ghid ${n}`);
          await target.click();
        },
      });
    });

    test("tasks and the bank", async ({ page }) => {
      await play(page, "create-task", locale, {
        "task-create.title": fill(`Ghid ${stamp} ${n}`),
        "task-create.assigneeId": pickFirst,
      });

      const bban = `FT${`${stamp}${n}`.padStart(18, "0").slice(-18)}`;
      const iban = `MD${ibanCheckDigits("MD", bban)}${bban}`;
      await page.goto("/en/bank/settings/accounts");
      await page.getByRole("button", { name: "Add Account" }).click();
      const drawer = page.getByRole("dialog");
      await drawer.getByRole("textbox", { name: /IBAN/ }).fill(iban);
      await drawer.getByRole("textbox", { name: /^Name/ }).fill(`Guide ${stamp} ${n}`);
      await drawer.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText(`Guide ${stamp} ${n}`).first()).toBeVisible();
      const statement = readFileSync(
        join(process.cwd(), "tests/fixtures/bank/fincombank-week.xml"),
        "latin1",
      ).replace(/IBAN_A="[A-Z0-9]+"/g, `IBAN_A="${iban}"`);
      await play(page, "import-bank-statement", locale, {
        "bank.file": (target) =>
          target.locator('input[type="file"]').setInputFiles({
            name: "extras.xml",
            mimeType: "application/xml",
            buffer: Buffer.from(statement, "latin1"),
          }),
      });
    });
  });
}

test.describe("the player", () => {
  test.use({ storageState: STATE });

  test("starts from the Help tab, is accessible, and Esc stops only the guide", async ({
    page,
  }) => {
    await page.goto("/en/tasks?help=1");
    await page.getByTestId("guide-create-task").click();
    await expect(page).not.toHaveURL(/help=1/);
    await expect(bubble(page)).toHaveAttribute("data-guide-state", "shown");
    for (const inDrawer of [false, true]) {
      if (inDrawer) {
        await primary(page).click();
        await expect(bubble(page)).toHaveAttribute("data-guide-step", "1");
        // The field asked for has the keyboard.
        await expect(page.locator('[data-guide="task-create.title"] input')).toBeFocused();
      }
      // Not half-way through the bubble's or the drawer's fade.
      await page.evaluate(() =>
        Promise.allSettled(document.getAnimations().map((a) => a.finished)),
      );
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
    }
    // It goes on after the page is loaded again: the drawer is gone, and the bubble says so.
    await page.reload();
    await expect(bubble(page)).toHaveAttribute("data-guide-state", "missing", { timeout: 10_000 });
    await bubble(page).getByRole("button", { name: "Back" }).click();
    await primary(page).click();
    await expect(page.locator('[data-guide="task-create.title"] input')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bubble(page)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("Next to another page asks first when a form has unsaved changes", async ({ page }) => {
    await press(page, "add-client", "en");
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await page.getByRole("button", { name: "New Task" }).click();
    await page.locator('[data-guide="task-create.title"] input').fill("Not saved yet");
    const asked = page.waitForEvent("dialog");
    const pressed = primary(page).click();
    const dialog = await asked;
    expect(dialog.type()).toBe("confirm");
    await dialog.dismiss();
    await pressed;
    await expect(page).toHaveURL(/\/en\/tasks$/);
    await expect(page.locator('[data-guide="task-create.title"] input')).toHaveValue(
      "Not saved yet",
    );
  });
});
