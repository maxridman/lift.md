"use server";

import { crewPolicy, prepaymentPolicy } from "@/composition";
import {
  postponeStageNotice,
  postponeStageNoticeSchema,
  sendStageNotice,
  sendStageNoticeSchema,
  addPermit,
  addPermitSchema,
  advanceStage,
  advanceStageSchema,
  attachPermitFiles,
  attachPermitFilesSchema,
  cancelPermit,
  cancelPermitSchema,
  movePermit,
  movePermitSchema,
  setStepSchema,
  setStepStatus,
  updatePermit,
  updatePermitSchema,
  assignTask,
  assignTaskSchema,
  attachProjectFiles,
  attachProjectFilesSchema,
  commentIdSchema,
  commentTask,
  commentTaskSchema,
  createProject,
  createProjectFormSchema,
  createTask,
  createTaskSchema,
  hideTaskComment,
  moveTask,
  moveTaskSchema,
  projectFromForm,
  setProjectStatus,
  setProjectStatusSchema,
  setTaskStatus,
  setTaskStatusSchema,
  stepBackStage,
  stepBackStageSchema,
  updateProject,
  updateProjectSchema,
  updateTask,
  updateTaskSchema,
} from "@/modules/projects";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/* Server actions for the projects pages (M4 phase 4); each service authorizes again. */

const PROJECTS = { revalidate: ["/[locale]/projects"] } as const;

export async function createProjectAction(raw: unknown) {
  return runAction(
    raw,
    createProjectFormSchema,
    (ctx, i, tx) => createProject(tx ?? getDb(), ctx, projectFromForm(i)),
    {
      ...PROJECTS,
      name: "projects.createProject",
      idempotency: { scope: "projects.createProject" },
    },
  );
}

export async function updateProjectAction(raw: unknown) {
  return runAction(raw, updateProjectSchema, (ctx, i) => updateProject(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.updateProject",
  });
}

export async function advanceStageAction(raw: unknown) {
  return runAction(
    raw,
    advanceStageSchema,
    (ctx, i) => advanceStage(getDb(), ctx, i, { prepayment: prepaymentPolicy, crew: crewPolicy }),
    {
      ...PROJECTS,
      name: "projects.advanceStage",
    },
  );
}

export async function stepBackStageAction(raw: unknown) {
  return runAction(raw, stepBackStageSchema, (ctx, i) => stepBackStage(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.stepBackStage",
  });
}

export async function setProjectStatusAction(raw: unknown) {
  return runAction(raw, setProjectStatusSchema, (ctx, i) => setProjectStatus(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.setProjectStatus",
  });
}

export async function createTaskAction(raw: unknown) {
  return runAction(raw, createTaskSchema, (ctx, i, tx) => createTask(tx ?? getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.createTask",
    idempotency: { scope: "projects.createTask" },
  });
}

export async function updateTaskAction(raw: unknown) {
  return runAction(raw, updateTaskSchema, (ctx, i) => updateTask(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.updateTask",
  });
}

export async function assignTaskAction(raw: unknown) {
  return runAction(raw, assignTaskSchema, (ctx, i) => assignTask(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.assignTask",
  });
}

export async function moveTaskAction(raw: unknown) {
  return runAction(raw, moveTaskSchema, (ctx, i) => moveTask(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.moveTask",
  });
}

export async function setTaskStatusAction(raw: unknown) {
  return runAction(raw, setTaskStatusSchema, (ctx, i) => setTaskStatus(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.setTaskStatus",
  });
}

export async function commentTaskAction(raw: unknown) {
  return runAction(raw, commentTaskSchema, (ctx, i) => commentTask(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.commentTask",
  });
}

export async function hideTaskCommentAction(raw: unknown) {
  return runAction(raw, commentIdSchema, (ctx, i) => hideTaskComment(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.hideTaskComment",
  });
}

export async function attachProjectFilesAction(raw: unknown) {
  return runAction(raw, attachProjectFilesSchema, (ctx, i) => attachProjectFiles(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.attachProjectFiles",
  });
}

/* Configuration steps and permits (CRM revision 2 PR B, ADR-080). */

export async function setStepAction(raw: unknown) {
  return runAction(raw, setStepSchema, (ctx, i) => setStepStatus(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.setStep",
  });
}

export async function addPermitAction(raw: unknown) {
  return runAction(raw, addPermitSchema, (ctx, i) => addPermit(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.addPermit",
  });
}

export async function updatePermitAction(raw: unknown) {
  return runAction(raw, updatePermitSchema, (ctx, i) => updatePermit(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.updatePermit",
  });
}

export async function movePermitAction(raw: unknown) {
  return runAction(raw, movePermitSchema, (ctx, i) => movePermit(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.movePermit",
  });
}

export async function cancelPermitAction(raw: unknown) {
  return runAction(raw, cancelPermitSchema, (ctx, i) => cancelPermit(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.cancelPermit",
  });
}

export async function attachPermitFilesAction(raw: unknown) {
  return runAction(raw, attachPermitFilesSchema, (ctx, i) => attachPermitFiles(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.attachPermitFiles",
  });
}

/** Stage notices to the client: Now or Not now (CRM revision 2 PR H2, ADR-086). */
export async function sendStageNoticeAction(raw: unknown) {
  return runAction(raw, sendStageNoticeSchema, (ctx, i) => sendStageNotice(getDb(), ctx, i), {
    ...PROJECTS,
    name: "projects.sendStageNotice",
  });
}

export async function postponeStageNoticeAction(raw: unknown) {
  return runAction(
    raw,
    postponeStageNoticeSchema,
    (ctx, i) => postponeStageNotice(getDb(), ctx, i),
    { revalidate: ["/[locale]/projects", "/[locale]/tasks"], name: "projects.postponeStageNotice" },
  );
}
