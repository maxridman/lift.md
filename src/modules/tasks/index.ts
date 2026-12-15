/** The tasks module's public API (ADR-076, docs/ARCHITECTURE.md section 4.2). */
export {
  MAX_TITLE,
  TASK_SOURCES,
  TASK_STATUSES,
  type TaskSource,
  type TaskStatus,
  titleFrom,
} from "./engine/tasks";
export {
  createTaskSchema,
  listTasksSchema,
  setTaskStatusFormSchema,
  setTaskStatusSchema,
  taskIdSchema,
  updateTaskSchema,
} from "./schemas";
export {
  canSee,
  canSetStatus,
  closeRosterTasks,
  createRosterTask,
  createTask,
  createTelegramTask,
  getTask,
  linkTelegramTasks,
  listLinkedTasks,
  listTasks,
  setTaskStatus,
  type Task,
  updateTask,
} from "./service/tasks";
