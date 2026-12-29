import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { HELP_ARTICLES } from "../../src/modules/help/articles";
import type { HelpArticle, HelpLocale } from "../../src/modules/help/engine/article";
import { GUIDE_TARGETS, type HelpGuide } from "../../src/modules/help/engine/guide";
import { ibanCheckDigits } from "../../src/platform/iban";
import { freshFirstAdmin, grantPermissions, setPasswordFromLink, signIn } from "./support/auth-db";
import {
  type GuideRecords,
  MONTH_TO_CLOSE,
  MONTH_TO_INVOICE,
  MONTH_WITH_DRAFTS,
  PAYROLL_APPROVED,
  PAYROLL_CALCULATED,
  seedGuideRecords,
} from "./support/guides-db";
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

/** Rights nobody has by role, given to the test's administrator. */
const BY_NAME = ["payroll.read", "payroll.write", "payroll.approve", "backups.download"];

/** A step's control, or what the player says instead. */
async function seen(page: Page, i: number): Promise<string> {
  const step = async () => Number((await stepShown(page)) ?? -1);
  await expect
    .poll(
      async () =>
        (await step()) > i ||
        ((await step()) === i &&
          (await bubble(page).getAttribute("data-guide-state")) !== "elsewhere"),
      { timeout: 15_000 },
    )
    .toBe(true);
  return (await step()) > i ? "passed" : (await bubble(page).getAttribute("data-guide-state"))!;
}

/**
 * Plays a guide up to its last button, which it only looks at: every control before it is on
 * screen, in the written order, with the cursor on it. A saving button in the middle is
 * pressed, since the steps after it need what it saved. Returns what went wrong, or null.
 */
async function reach(
  page: Page,
  id: string,
  locale: HelpLocale,
  acts: Record<string, Act> = {},
): Promise<string | null> {
  const { guide } = byId.get(id)!;
  await start(page, id, locale);
  for (const [i, step] of guide.steps.entries()) {
    const state = await seen(page, i).catch(() => "never came");
    if (state === "passed" && step.optional) continue;
    if (state !== "shown") return `${id}, step ${i + 1} (${step.target}): ${state}`;
    const kind = step.look ? "look" : GUIDE_TARGETS[step.target!];
    if (i === guide.steps.length - 1) return null;
    const act = acts[step.target!];
    if (act) await act(control(page, step.target!), page);
    if (kind === "commit") {
      if (!act) await control(page, step.target!).click();
    } else if (kind === "choose" && !act) {
      const target = control(page, step.target!);
      const inside = target
        .locator("a[data-row-link], tbody a[href], tbody button, li a[href]")
        .locator("visible=true")
        .first();
      await ((await inside.count()) ? inside : target).click();
    } else if (kind !== "choose") await primary(page).click();
  }
  return null;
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
      // This test's own stop: others may wait in the queue, or have a return planned already.
      const own = (id: string) =>
        page
          .getByRole("listitem")
          .filter({ hasText: internalCode })
          .locator(`[data-guide="${id}"]`);
      await play(page, "confirm-stop", locale, {
        // Saved at once: choosing the other state is the person's press.
        "stops.state": () => own("stops.state").getByRole("radio").nth(1).click(),
        "stops.confirm": () => own("stops.confirm").click(),
      });
      await play(page, "back-in-service", locale, {
        "stops.back": () => own("stops.back").click(),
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

/** Every other guide, a few at a time. The few that save in the middle add records of their own. */
const PLAYED = new Set([
  ...["generate-statements", "change-amount", "approve-statements", "confirm-stop"],
  ...["back-in-service", "approve-part", "add-client", "add-elevator", "create-task"],
  "import-bank-statement",
]);
const REACHED = [...byId.keys()].filter((id) => !PLAYED.has(id));
/** A record by its page's address, by a cell's text, or by its place in the list. */
const month =
  (value: string): Act =>
  (target) =>
    target.locator(`a[href$="/billing/periods/${value}"]`).first().click();
const elevator =
  (code: string): Act =>
  (_first, page) =>
    page.locator(`li[data-elevator="${code}"] [data-guide="board.elevator"]`).first().click();
const rowOf =
  (text: string): Act =>
  (target) =>
    target.locator("tr", { hasText: text }).locator("a[data-row-link]").first().click();

/** Types into the list's search and waits for its result: a row opened before that is lost. */
async function search(page: Page, text: string) {
  await page.getByRole("searchbox").first().fill(text);
  await page.waitForURL((url) => [...url.searchParams.values()].includes(text));
  await page.waitForLoadState("networkidle");
}

const payroll =
  (value: string): Act =>
  async (target, page) => {
    await page.locator('input[name="month"]').fill(value);
    await target.click();
  };

/** What a person does differently from "the first record of the list". */
function actsFor(id: string, made: GuideRecords): Record<string, Act> {
  const others = { "table.admin-users": rowOf("@example.com") };
  const all: Record<string, Record<string, Act>> = {
    "put-back-in-service": { "board.elevator": elevator(made.stoppedCode) },
    "stop-billing-choice": { "board.elevator": elevator(made.stoppedCode) },
    "confirm-reported-stop": { "board.elevator": elevator(made.reportedCode) },
    "issue-invoices": { "table.billing-periods": month(MONTH_TO_INVOICE) },
    "correct-statement": { "table.billing-periods": month(MONTH_TO_INVOICE) },
    "delete-drafts": { "table.billing-periods": month(MONTH_WITH_DRAFTS) },
    "close-month": { "table.billing-periods": month(MONTH_TO_CLOSE) },
    "reverse-payment": { "table.billing-payments": row(1) },
    "deactivate-user": others,
    "sign-out-user": {
      "table.admin-users": async (target, page) => {
        await search(page, email);
        await rowOf(email)(target, page);
      },
    },
    "grant-permission": others,
    "delete-role": { "table.admin-roles": rowOf("Ghid") },
    "approve-payroll": { "payroll.open": payroll(PAYROLL_CALCULATED) },
    "reopen-payroll": { "payroll.open": payroll(PAYROLL_APPROVED) },
    "add-company-client": {
      "table.register-company-search": async (_target, page) => {
        await search(page, "COMPANIA");
      },
    },
    "task-note-reminder": { "tasks.note": (target) => target.fill("Ghid") },
    "add-bank-account": {
      "add-bank.iban": fill(made.iban),
      "contact.fullName": fill("Ghid"),
    },
    "contract-add-elevator": {
      "table.register-clients": async (target, page) => {
        await search(page, `${made.tag}S`);
        await rowOf(`${made.tag}S`)(target, page);
      },
      "attach-elevator.elevatorId": pickFirst,
      "set-fee.monthlyFeeBani": fill("400,00"),
    },
    "submit-offer": {
      // A lead without a client is asked about its building first.
      "offers.new": async (target, page) => {
        await target.click();
        const save = page.locator('[data-guide="offer-prospect.submit"]');
        await save.or(control(page, "offers.edit")).first().waitFor();
        if (await save.count()) await save.click();
      },
      "offer-edit.lines": async (target) => {
        await target.getByRole("textbox").first().fill("Ghid");
        await target.getByRole("textbox").last().fill("1000,00");
      },
    },
    // The first request's part may have no number, and a search needs one.
    "find-prices": { "part-search.partNumber": fill("GCA26800KX1") },
    "share-folder": { "files-folder-name.name": fill(`Ghid ${made.tag}`) },
    "import-register": {
      "import.file": (target) =>
        target.locator('input[type="file"]').setInputFiles({
          name: "registru.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          buffer: made.workbook,
        }),
    },
    "add-employee": { "payroll-employee-new.name": fill(`Ghid ${made.tag}`) },
    "import-contract-files": {
      "contract-files.choose": async (_target, page) => {
        const files = page.locator('input[type="file"]').first();
        await files.setInputFiles({
          name: made.contractFile,
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4"),
        });
      },
    },
  };
  return all[id] ?? {};
}

const PER_TEST = 12;
const AT_ONCE = 4;

for (const [n, locale] of LOCALES.entries()) {
  test.describe(`every other guide finds its controls in ${locale}`, () => {
    test.use({ storageState: STATE });
    test.setTimeout(180_000);
    let made: GuideRecords;
    test.beforeAll(async () => {
      await grantPermissions(email, BY_NAME);
      made = await seedGuideRecords(email, `${n}${String(stamp).slice(-6)}`);
    });

    for (let from = 0; from < REACHED.length; from += PER_TEST) {
      const ids = REACHED.slice(from, from + PER_TEST);
      test(`${ids[0]} to ${ids.at(-1)}`, async ({ context }) => {
        const queue = [...ids];
        const problems: string[] = [];
        await Promise.all(
          Array.from({ length: AT_ONCE }, async () => {
            for (let id = queue.shift(); id; id = queue.shift()) {
              // A guide lives in its tab's session storage: a new page has none running.
              const page = await context.newPage();
              const problem = await reach(page, id, locale, actsFor(id, made)).catch(
                (e: Error) => `${id}: ${e.message.split("\n")[0]}`,
              );
              if (problem) {
                problems.push(problem);
                await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
              }
              await page.close();
            }
          }),
        );
        expect(problems).toEqual([]);
      });
    }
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
        Promise.allSettled(
          document
            .getAnimations()
            // The AI assistant button pulses without end (ADR-116).
            .filter((a) => a.effect?.getTiming().iterations !== Infinity)
            .map((a) => a.finished),
        ),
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
