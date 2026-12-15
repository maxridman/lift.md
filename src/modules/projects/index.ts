/**
 * Public interface of the projects module (docs/ARCHITECTURE.md section 4.2,
 * ADR-058): installation projects, their four stages, board tasks and history.
 */
export {
  advanceStage,
  type AdvanceDeps,
  type CompletedInstallation,
  createProject,
  getProject,
  getProjectPrepayment,
  listCompletedInstallations,
  listProjectHistory,
  listProjects,
  type Project,
  PREPAYMENT_OVERRIDE,
  PROJECT_CREATED,
  STAGE_COMPLETED,
  type ProjectEvent,
  type ProjectStage,
  setProjectStatus,
  stepBackStage,
  updateProject,
} from "./service/projects";
export {
  assignTask,
  attachProjectFiles,
  canWorkOn,
  commentTask,
  createTask,
  getBoard,
  getTask,
  hideTaskComment,
  listMyTasks,
  listProjectFiles,
  type MyTask,
  moveTask,
  PROJECT_FILES,
  type ProjectFile,
  setTaskStatus,
  type Task,
  type TaskComment,
  type TaskDetail,
  updateTask,
} from "./service/tasks";
export {
  fieldReportSchema,
  PROCUREMENT_HISTORY_SUBSCRIBER,
  recordFieldReport,
  recordProcurementHistory,
} from "./service/history";
export {
  CONTRACT_REGISTERED_SUBSCRIBER,
  createProjectFromOffer,
  FROM_OFFER_SUBSCRIBER,
  recordContractRegistered,
  type OfferContract,
} from "./service/from-offer";
export * from "./schemas";
export {
  advance,
  changeStatus,
  PROJECT_STATUSES,
  type ProjectStatus,
  type Stage,
  STAGES,
  stepBack,
} from "./engine/stages";
export {
  addPermit,
  attachPermitFiles,
  cancelPermit,
  type Configuration,
  getConfiguration,
  movePermit,
  type Permit,
  type ProjectStep,
  setStepStatus,
  updatePermit,
} from "./service/configuration";
export {
  DEFAULT_PERMITS,
  designDone,
  PERMIT_AUTHORITIES,
  PERMIT_COLUMNS,
  PERMIT_STATUSES,
  type PermitAuthority,
  type PermitColumn,
  type PermitStatus,
  type Prepayment,
  prepaymentGate,
  STEP_KINDS,
  STEP_STATUSES,
  type StepKind,
  type StepStatus,
} from "./engine/configuration";
export {
  createFakeCrew,
  createFakePrepayment,
  type CrewPolicy,
  type PrepaymentPolicy,
} from "./ports";
export {
  getStageNotice,
  postponeStageNotice,
  sendStageNotice,
  type StageNotice,
} from "./service/notices";
