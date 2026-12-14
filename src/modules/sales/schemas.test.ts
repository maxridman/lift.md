import { describe, expect, it } from "vitest";

import { createLeadFormSchema, createLeadSchema, updateOpportunityFormSchema } from "./schemas";

const SITE = "11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222";
const lead = { title: "Lift for bl. 3", site: null, prospectName: "", source: "phone" };

function issue(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return result.error?.issues.find((i) => i.path[0] === "prospectName");
}

describe("lead applicant rule", () => {
  it("asks for an applicant or a client and building, not a bare 'required'", () => {
    const found = issue(createLeadFormSchema.safeParse(lead));
    expect(found?.message).toBe("errors.applicantOrSite");
  });

  it("accepts a lead with only the applicant", () => {
    expect(createLeadFormSchema.safeParse({ ...lead, prospectName: "Asociația 12" }).success).toBe(
      true,
    );
  });

  it("accepts a lead with only a client and building", () => {
    expect(createLeadFormSchema.safeParse({ ...lead, site: SITE }).success).toBe(true);
  });

  it("uses the same message in the service and edit schemas", () => {
    expect(issue(createLeadSchema.safeParse({ title: "x", source: "phone" }))?.message).toBe(
      "errors.applicantOrSite",
    );
    const edit = updateOpportunityFormSchema.safeParse({
      ...lead,
      id: "33333333-3333-4333-8333-333333333333",
      version: 1,
      ownerId: null,
    });
    expect(issue(edit)?.message).toBe("errors.applicantOrSite");
  });
});
