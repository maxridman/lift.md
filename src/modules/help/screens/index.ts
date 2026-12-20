import type { HelpScreenFile } from "../engine/article";
import elevatorBoard from "./elevator-board.json";
import stops from "./stops.json";
import parts from "./parts.json";
import servicingQueries from "./servicing-queries.json";
import billingPeriods from "./billing-periods.json";
import receivables from "./receivables.json";
import payments from "./payments.json";
import bank from "./bank.json";
import tasks from "./tasks.json";
import clients from "./clients.json";
import elevators from "./elevators.json";
import contracts from "./contracts.json";
import projects from "./projects.json";
import purchaseRequests from "./purchase-requests.json";
import phone from "./phone.json";

/**
 * Screenshot records written by `pnpm help:screens` (ADR-100), one JSON file
 * per article: picture sizes and marker boxes. The pictures are in
 * public/help/<article id>/. A new article with screenshots adds its file here.
 */
export const HELP_SCREENS: Readonly<Record<string, HelpScreenFile>> = {
  "elevator-board": elevatorBoard as HelpScreenFile,
  stops: stops as HelpScreenFile,
  parts: parts as HelpScreenFile,
  "servicing-queries": servicingQueries as HelpScreenFile,
  "billing-periods": billingPeriods as HelpScreenFile,
  receivables: receivables as HelpScreenFile,
  payments: payments as HelpScreenFile,
  bank: bank as HelpScreenFile,
  tasks: tasks as HelpScreenFile,
  clients: clients as HelpScreenFile,
  elevators: elevators as HelpScreenFile,
  contracts: contracts as HelpScreenFile,
  projects: projects as HelpScreenFile,
  "purchase-requests": purchaseRequests as HelpScreenFile,
  phone: phone as HelpScreenFile,
};
