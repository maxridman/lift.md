import { MAX_PUSH_BYTES, pushPayload } from "./push-message";

const base = {
  title: "Новая задача",
  body: "Проверить лифт",
  navigate: "https://crm.example/ru/notifications/open/1",
  tag: "t1",
  silent: false,
  badge: 3,
};
const size = (s: string) => new TextEncoder().encode(s).length;

describe("pushPayload", () => {
  it("writes declarative web push JSON", () => {
    expect(JSON.parse(pushPayload(base))).toEqual({
      web_push: 8030,
      notification: {
        title: "Новая задача",
        body: "Проверить лифт",
        navigate: base.navigate,
        tag: "t1",
        silent: false,
        app_badge: "3",
      },
    });
  });

  it("leaves out an empty body", () => {
    const { body: _body, ...rest } = base;
    expect(JSON.parse(pushPayload(rest)).notification).not.toHaveProperty("body");
  });

  it("cuts long words with an ellipsis", () => {
    const { notification } = JSON.parse(pushPayload({ ...base, title: "я".repeat(500) }));
    expect(notification.title).toHaveLength(120);
    expect(notification.title.endsWith("…")).toBe(true);
  });

  it("stays under the size limit even when every character is large", () => {
    const payload = pushPayload({ ...base, title: "🛗".repeat(200), body: "\u0001🛗".repeat(500) });
    expect(size(payload)).toBeLessThanOrEqual(MAX_PUSH_BYTES);
    expect(JSON.parse(payload).notification.body).not.toContain("\uFFFD");
  });

  it("drops the body when the address alone fills the message", () => {
    const payload = pushPayload({ ...base, navigate: `https://crm.example/${"a".repeat(2900)}` });
    expect(JSON.parse(payload).notification).not.toHaveProperty("body");
  });
});
