import { describe, expect, it } from "vitest";

import { createFakeTelegram } from "@/integrations/telegram/fake";

import { BOT_COMMANDS, registerBot } from "./telegram";

describe("registerBot", () => {
  it("sets the webhook, both command menus and the Mini App button (ADR-066)", async () => {
    const telegram = createFakeTelegram();
    const url = await registerBot(telegram, {
      appUrl: "https://crm.lift.md/",
      secret: "s".repeat(32),
    });

    expect(url).toBe("https://crm.lift.md/api/v1/telegram/webhook");
    expect(telegram.webhooks).toEqual([{ url, secretToken: "s".repeat(32) }]);
    expect(telegram.commands.map((c) => c.languageCode)).toEqual([undefined, "ru"]);
    expect(telegram.commands[0]?.commands).toHaveLength(BOT_COMMANDS.ro.length);
    expect(telegram.menuButtons).toEqual([{ text: "lift.md", url: "https://crm.lift.md/tg" }]);
  });
});
