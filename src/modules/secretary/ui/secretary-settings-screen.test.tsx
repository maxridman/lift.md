import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { SecretarySettingsScreen, type SecretarySettingsProps } from "./secretary-settings-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/secretary",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ANA = "019b0000-0000-7000-8000-000000000001";
const ION = "019b0000-0000-7000-8000-000000000002";
const overview: SecretarySettingsProps["overview"] = {
  settings: {
    nameRo: "Vira",
    nameRu: "Вира",
    nameEn: "Vira",
    tone: "warm",
    answerLength: "short",
    jokes: true,
    instructions: "",
    voiceModel: "v4",
    voiceIdRo: null,
    voiceIdRu: "gelrownZgbRhxH6LI78J",
    voiceIdEn: null,
    speed: 100,
    stability: 50,
    model: "fast",
    version: 3,
  },
  people: [
    { id: ANA, name: "Ana Rusu", format: null },
    {
      id: ION,
      name: "Ion Munteanu",
      format: {
        userId: ION,
        language: "ru",
        addressRo: null,
        addressRu: "Иван Петрович",
        addressEn: null,
        tone: "formal",
        answerLength: null,
        jokes: false,
        instructions: "Говори громче.",
        version: 2,
      },
    },
  ],
  unanswered: [
    {
      id: ANA,
      locale: "ro",
      question: "When is the office party?",
      at: new Date("2026-12-30T08:00Z"),
    },
  ],
  totals: { calls: 4, seconds: 125, questions: 9 },
};

function show(spentMicroUsd = 1_250_000) {
  const save = () => vi.fn(async (_values: unknown) => ({ ok: true as const, data: null }));
  const actions = { settings: save(), person: save(), budget: save() };
  renderWithIntl(
    <ToastProvider>
      <SecretarySettingsScreen
        overview={overview}
        use={{ budgetUsd: 50, version: 1, spentMicroUsd, lines: [] }}
        actions={actions}
      />
    </ToastProvider>,
  );
  return { actions, user: userEvent.setup() };
}

describe("SecretarySettingsScreen", () => {
  beforeEach(cleanup);

  it("shows the month, the character and what differs for each person", () => {
    show();
    expect(screen.getByText(/\$1\.25/)).toBeInTheDocument();
    expect(screen.queryByText(/budget is spent/)).toBeNull();
    const ion = screen.getByText("Ion Munteanu").closest("li")!;
    expect(ion).toHaveTextContent(
      "Russian · “Иван Петрович” · Formal · No jokes · Own instructions",
    );
    expect(screen.getByText("Ana Rusu").closest("li")!).toHaveTextContent("As for everyone");
    expect(screen.getByText("When is the office party?")).toBeInTheDocument();
  });

  it("says when the month's budget is spent", () => {
    show(50_000_000);
    expect(screen.getByText(/budget is spent/)).toBeInTheDocument();
  });

  it("saves the character with the version it was read at", async () => {
    const { actions, user } = show();
    await user.click(screen.getByRole("button", { name: "Change Character" }));
    const name = await screen.findByLabelText(/Name in Russian/);
    await user.clear(name);
    await user.type(name, "Майя");
    await user.type(screen.getByLabelText(/voice ID for Romanian/), "gbLy9ep70G3JW53cTzFC");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.settings).toHaveBeenCalled());
    expect(actions.settings.mock.calls[0]![0]).toMatchObject({
      nameRu: "Майя",
      jokes: true,
      voiceIdRo: "gbLy9ep70G3JW53cTzFC",
      voiceIdRu: "gelrownZgbRhxH6LI78J",
      voiceIdEn: null,
      version: 3,
    });
  });

  it("saves one person's format, and leaves the rest as for everyone", async () => {
    const { actions, user } = show();
    await user.click(screen.getByRole("button", { name: "Change the format for Ana Rusu" }));
    await user.type(await screen.findByLabelText(/in Russian/), "Анна Ивановна");
    await user.type(screen.getByLabelText(/Instructions/), "Speak slowly.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.person).toHaveBeenCalled());
    expect(actions.person.mock.calls[0]![0]).toMatchObject({
      userId: ANA,
      addressRu: "Анна Ивановна",
      instructions: "Speak slowly.",
      version: 0,
    });
  });

  it("changes the calls' own budget line", async () => {
    const { actions, user } = show();
    await user.click(screen.getByRole("button", { name: "Change Budget" }));
    const budget = await screen.findByLabelText(/Monthly budget/);
    await user.clear(budget);
    await user.type(budget, "80");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.budget).toHaveBeenCalled());
    expect(actions.budget.mock.calls[0]![0]).toMatchObject({
      line: "secretary",
      monthlyBudgetUsd: 80,
    });
  });
});
