import { isUuid } from "../ids/ids";
import { jobId } from "./jobs";

describe("jobId", () => {
  const event = "0190a000-0000-7000-8000-000000000001";

  it("is the same uuid for the same subscriber and event", () => {
    expect(jobId("notifications.deliver", event)).toBe(jobId("notifications.deliver", event));
  });

  it("differs per subscriber and per event", () => {
    const ids = new Set([
      jobId("notifications.deliver", event),
      jobId("billing.render_pdf", event),
      jobId("notifications.deliver", "0190a000-0000-7000-8000-000000000002"),
    ]);
    expect(ids.size).toBe(3);
  });

  it("is a valid RFC 9562 uuid (version 8)", () => {
    const id = jobId("notifications.deliver", event);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(isUuid(id)).toBe(true);
  });
});
