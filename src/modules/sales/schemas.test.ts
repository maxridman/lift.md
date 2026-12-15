import { describe, expect, it } from "vitest";

import {
  addElevatorSpecSchema,
  createLeadFormSchema,
  createLeadSchema,
  updateOpportunityFormSchema,
} from "./schemas";

const SITE = "11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222";
const lead = {
  title: "Lift for bl. 3",
  site: null,
  prospectName: "",
  prospectPhone: "",
  prospectEmail: "",
  source: "phone",
};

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

  it("accepts a lead with only the applicant and a phone", () => {
    expect(
      createLeadFormSchema.safeParse({
        ...lead,
        prospectName: "Asociația 12",
        prospectPhone: "+37369000000",
      }).success,
    ).toBe(true);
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

describe("lead required fields (CRM revision 2)", () => {
  const field = (result: ReturnType<typeof createLeadSchema.safeParse>, name: string) =>
    result.error?.issues.find((i) => i.path[0] === name)?.message;

  it("needs a phone or an email for a prospect", () => {
    const none = createLeadSchema.safeParse({ prospectName: "Ion", source: "phone" });
    expect(field(none, "prospectPhone")).toBe("errors.contactRequired");
    const email = createLeadSchema.safeParse({
      prospectName: "Ion",
      prospectEmail: "ion@example.md",
      source: "website",
    });
    expect(email.success).toBe(true);
  });

  it("says only what is wrong with a mistyped phone, not that it is missing", () => {
    const result = createLeadSchema.safeParse({
      prospectName: "Ion",
      prospectPhone: "abc",
      source: "phone",
    });
    expect(result.error?.issues.map((i) => i.message)).toEqual(["errors.phone"]);
  });

  it("takes the client's own contacts for a client from the register", () => {
    const client = createLeadSchema.safeParse({
      clientId: "11111111-1111-4111-8111-111111111111",
      buildingId: "22222222-2222-4222-8222-222222222222",
      source: "existing_client",
    });
    expect(client.success).toBe(true);
  });

  it("has no default source: the person picks one", () => {
    const result = createLeadSchema.safeParse({ prospectName: "Ion", prospectPhone: "069000000" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.path[0] === "source")).toBe(true);
  });

  it("lets the title be empty and keeps the project and building stage", () => {
    const result = createLeadFormSchema.safeParse({
      ...lead,
      title: "",
      prospectName: "Ion",
      prospectPhone: "069000000",
      projectStage: "design_approved",
      buildingStage: "",
    });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      title: null,
      projectStage: "design_approved",
      buildingStage: null,
    });
    expect(
      createLeadFormSchema.safeParse({ ...lead, prospectName: "Ion", projectStage: "soon" })
        .success,
    ).toBe(false);
  });
});

describe("client elevator specification block", () => {
  const block = {
    opportunityId: "11111111-1111-4111-8111-111111111111",
    quantity: 2,
    kind: "passenger",
  };

  it("needs only the quantity and the kind", () => {
    const result = addElevatorSpecSchema.safeParse(block);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ loadKg: null, speed: null, machineRoom: null });
  });

  it("takes the speed in m/s with up to two decimals", () => {
    expect(addElevatorSpecSchema.safeParse({ ...block, speed: "1.6" }).data?.speed).toBe("1.6");
    expect(addElevatorSpecSchema.safeParse({ ...block, speed: "1,75" }).data?.speed).toBe("1.75");
    expect(addElevatorSpecSchema.safeParse({ ...block, speed: "fast" }).success).toBe(false);
  });

  it("refuses a zero quantity and an unknown kind", () => {
    expect(addElevatorSpecSchema.safeParse({ ...block, quantity: 0 }).success).toBe(false);
    expect(addElevatorSpecSchema.safeParse({ ...block, kind: "rocket" }).success).toBe(false);
  });
});
