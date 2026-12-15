import { z } from "zod";

import {
  PERMIT_AUTHORITIES,
  PERMIT_COLUMNS,
  STEP_KINDS,
  STEP_STATUSES,
} from "./engine/configuration";
import { PROJECT_STATUSES, STAGES } from "./engine/stages";

/** Zod schemas for the projects module's inputs (docs/API.md, ADR-058). */

const isoDate = z.iso.date();
/** Optional text: empty means none. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const reason = z.string().trim().min(3).max(500);

export const stageSchema = z.enum(STAGES);
export const projectStatusSchema = z.enum(PROJECT_STATUSES);

const datesOrdered = (v: { plannedStart?: string | null; plannedEnd?: string | null }) =>
  !v.plannedStart || !v.plannedEnd || v.plannedStart <= v.plannedEnd;

export const createProjectSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    clientId: z.uuid(),
    buildingId: z.uuid(),
    managerId: z.uuid().nullish(),
    plannedStart: isoDate.nullish(),
    plannedEnd: isoDate.nullish(),
    description: optText(5000),
  })
  .refine(datesOrdered, { path: ["plannedEnd"], message: "errors.dateOrder" });

export const updateProjectSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    title: z.string().trim().min(1).max(200),
    managerId: z.uuid().nullish(),
    plannedStart: isoDate.nullish(),
    plannedEnd: isoDate.nullish(),
    description: optText(5000),
  })
  .refine(datesOrdered, { path: ["plannedEnd"], message: "errors.dateOrder" });

export const advanceStageSchema = z.object({
  id: z.uuid(),
  from: stageSchema,
  /** Lets Configuration go to Ordering before the prepayment is paid (the accountant, ADR-080). */
  reason: reason.nullish(),
});
export const stepBackStageSchema = z.object({ id: z.uuid(), from: stageSchema, reason });
export const setProjectStatusSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(["active", "on_hold", "cancelled"]),
    reason: optText(500),
  })
  .refine((v) => v.status !== "cancelled" || (v.reason?.length ?? 0) >= 3, {
    path: ["reason"],
    message: "errors.required",
  });

export const listProjectsSchema = z.object({
  status: projectStatusSchema.optional(),
  stage: stageSchema.optional(),
  clientId: z.uuid().optional(),
  managerId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  open: z.boolean().optional(),
  overdueOn: isoDate.optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const projectIdSchema = z.object({ id: z.uuid() });
export const projectHistorySchema = z.object({
  id: z.uuid(),
  before: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(200).default(100),
});

/* Board tasks, comments and files (M4 phase 2). */

const roleCode = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);

export const createTaskSchema = z.object({
  projectId: z.uuid(),
  stage: stageSchema,
  title: z.string().trim().min(1).max(200),
  description: optText(5000),
  assigneeId: z.uuid().nullish(),
  departmentRole: roleCode.nullish(),
  dueOn: isoDate.nullish(),
});

export const updateTaskSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  description: optText(5000),
  dueOn: isoDate.nullish(),
});

export const assignTaskSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  assigneeId: z.uuid().nullish(),
  departmentRole: roleCode.nullish(),
});

/** `position` past the end of the column puts the task last. */
export const moveTaskSchema = z.object({
  id: z.uuid(),
  stage: stageSchema,
  position: z.number().int().min(0).max(10_000),
});

export const setTaskStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(["open", "done", "cancelled"]),
});

export const taskIdSchema = z.object({ id: z.uuid() });
export const commentTaskSchema = z.object({
  taskId: z.uuid(),
  body: z.string().trim().min(1).max(5000),
});
export const commentIdSchema = z.object({ id: z.uuid() });
export const attachProjectFilesSchema = z.object({
  projectId: z.uuid(),
  taskId: z.uuid().nullish(),
  fileIds: z.array(z.uuid()).min(1).max(20),
});
export const listMyTasksSchema = z.object({
  limit: z.number().int().min(1).max(200).default(100),
});

/**
 * The "New Project" form: the site is one choice, `clientId:buildingId`
 * (the service still checks that the building is the client's).
 */
export const createProjectFormSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    site: z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i, "errors.required"),
    managerId: z.uuid().nullish(),
    plannedStart: isoDate.nullish(),
    plannedEnd: isoDate.nullish(),
    description: optText(5000),
  })
  .refine(datesOrdered, { path: ["plannedEnd"], message: "errors.dateOrder" });

export function projectFromForm(form: z.output<typeof createProjectFormSchema>) {
  const [clientId, buildingId] = form.site.split(":") as [string, string];
  const { title, managerId, plannedStart, plannedEnd, description } = form;
  return { title, managerId, plannedStart, plannedEnd, description, clientId, buildingId };
}

/* Configuration steps and permits (CRM revision 2 PR B, ADR-080). */

export const setStepSchema = z.object({
  projectId: z.uuid(),
  kind: z.enum(STEP_KINDS),
  status: z.enum(STEP_STATUSES),
  version: z.number().int().min(1),
});

const permitFields = {
  responsibleId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  submittedOn: isoDate.nullish().transform((v) => v ?? null),
  documentNumber: optText(100),
  receivedOn: isoDate.nullish().transform((v) => v ?? null),
  notes: optText(2000),
};
const permitDates = (v: { submittedOn: string | null; receivedOn: string | null }) =>
  !v.submittedOn || !v.receivedOn || v.submittedOn <= v.receivedOn;

export const addPermitSchema = z
  .object({
    projectId: z.uuid(),
    authority: z.enum(PERMIT_AUTHORITIES),
    authorityName: optText(100),
    ...permitFields,
  })
  // A name typed before switching to CTSiC or INST is dropped, not refused.
  .transform((v) => ({ ...v, authorityName: v.authority === "other" ? v.authorityName : null }))
  .refine((v) => (v.authority === "other") === (v.authorityName !== null), {
    path: ["authorityName"],
    message: "errors.required",
  })
  .refine(permitDates, { path: ["receivedOn"], message: "errors.dateOrder" });

export const updatePermitSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    authorityName: optText(100),
    ...permitFields,
  })
  .refine(permitDates, { path: ["receivedOn"], message: "errors.dateOrder" });

export const movePermitSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  status: z.enum(PERMIT_COLUMNS),
});

export const cancelPermitSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  reason,
});

export const attachPermitFilesSchema = z.object({
  permitId: z.uuid(),
  fileIds: z.array(z.uuid()).min(1).max(20),
});

/** Stage notices to the client (CRM revision 2 PR H2, ADR-086). `stageLabel` is the stage's name in the client's words. */
export const sendStageNoticeSchema = z.object({
  projectId: z.uuid(),
  templateId: z.uuid(),
  channel: z.enum(["sms", "email", "both"]),
  stageLabel: z.string().trim().min(1).max(60),
});
export const postponeStageNoticeSchema = z.object({
  projectId: z.uuid(),
  stageLabel: z.string().trim().min(1).max(60),
});
