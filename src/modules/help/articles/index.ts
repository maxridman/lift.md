import type { HelpArticle } from "../engine/article";
import { elevatorBoard } from "./elevator-board";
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
];
