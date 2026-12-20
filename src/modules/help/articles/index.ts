import type { HelpArticle } from "../engine/article";
import { elevatorBoard } from "./elevator-board";
import { home } from "./home";
import { overview } from "./overview";
import { notifications } from "./notifications";
import { profile } from "./profile";
import { files } from "./files";
import { mail } from "./mail";
import { map } from "./map";
import { companies } from "./companies";
import { registerImport } from "./register-import";
import { registerChanges } from "./register-changes";
import { servicingRoster } from "./servicing-roster";
import { installationRoster } from "./installation-roster";
import { installationQueries } from "./installation-queries";
import { installationMaterials } from "./installation-materials";
import { projectTasks } from "./project-tasks";
import { stops } from "./stops";
import { parts } from "./parts";
import { servicingQueries } from "./servicing-queries";
import { billingPeriods } from "./billing-periods";
import { receivables } from "./receivables";
import { payments } from "./payments";
import { bank } from "./bank";
import { tasks } from "./tasks";
import { clients } from "./clients";
import { elevators } from "./elevators";
import { contracts } from "./contracts";
import { projects } from "./projects";
import { purchaseRequests } from "./purchase-requests";
import { phone } from "./phone";
import { improvementRequests } from "./improvement-requests";
import { news } from "./news";
import { suggestions } from "./suggestions";

/** Every help article (ADR-100). A new article is added here and its pages leave the backlog. */
export const HELP_ARTICLES: readonly HelpArticle[] = [
  elevatorBoard,
  suggestions,
  improvementRequests,
  news,
  stops,
  parts,
  servicingQueries,
  billingPeriods,
  receivables,
  payments,
  bank,
  tasks,
  clients,
  elevators,
  contracts,
  projects,
  purchaseRequests,
  phone,
  home,
  overview,
  notifications,
  profile,
  files,
  mail,
  map,
  companies,
  registerImport,
  registerChanges,
  servicingRoster,
  installationRoster,
  installationQueries,
  installationMaterials,
  projectTasks,
];
