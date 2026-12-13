/**
 * Public interface of the projects module (docs/ARCHITECTURE.md section 4.2,
 * ADR-058): installation projects, their four stages, board tasks and history.
 */
export {
  advanceStage,
  createProject,
  getProject,
  listProjectHistory,
  listProjects,
  type Project,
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
export { PROCUREMENT_HISTORY_SUBSCRIBER, recordProcurementHistory } from "./service/history";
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
