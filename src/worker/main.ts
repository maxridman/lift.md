/**
 * Worker process (docs/ARCHITECTURE.md section 3.5): the outbox relay loop
 * and the pg-boss consumers. Same image as the app, started as
 * `node dist/worker.js` (`pnpm worker:dev` locally). Connects as lift_app;
 * the migrate container has installed pg-boss and the queues.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  clientAddressBook,
  efacturaFactoryFromEnv,
  mailerFromEnv,
  geocoderFromEnv,
  mailServersFromEnv,
  pdfRendererFromEnv,
  periodLock,
  registerSourceFromEnv,
  tenderFeedFromEnv,
  bankRateFeedFromEnv,
  exchangeRateFeedFromEnv,
  scannerFromEnv,
  secretBoxFromEnv,
  smsGateway,
  statementParsers,
  storageFromEnv,
  telegramDownloadLimit,
  supplierDetails,
  telegramFromEnv,
  assistantModelFromEnv,
  voiceProviderFromEnv,
  partSearchModelsFromEnv,
  questionTranscriberFromEnv,
  speakerFromEnv,
  structurerFromEnv,
  transcriberFromEnv,
  vatPolicy,
  expectedPushPublicKey,
  pushGatewayFromEnv,
} from "@/composition";
import { sweepAssistant } from "@/modules/assistant";
import { secretaryWorker, sweepSecretary } from "@/modules/secretary";
import { sweepPartSearches, sweepSupplierAnswers } from "@/modules/procurement";
import { failStaleBankImports } from "@/modules/bank";
import { sweepExpiredOauthCodes } from "@/modules/mail";
import {
  ERASE_SUBSCRIBER,
  type PdfRenderer,
  RESCAN_QUEUE,
  sweepStaleUploads,
} from "@/modules/documents";
import { expireStaleDeliveries, sweepPush } from "@/modules/notifications";
import { VISIT_RECORDED_SUBSCRIBER } from "@/modules/roster";
import { sendUpsReminders } from "@/modules/servicing";
import { sendCalendarReminders, sendDueReminders } from "@/modules/tasks";
import {
  sendIdleReminders,
  sweepTelegramInbox,
  sweepUnheardVoices,
  sweepOpenVisits,
  sweepAutoClose,
  sweepVisitChats,
  sweepNotices,
  sweepWordlessMedia,
  sweepUnstructuredReports,
} from "@/modules/telegram";
import { chisinauHour, todayInChisinau } from "@/platform/dates";
import { poolConfig } from "@/platform/db";
import { parseServerEnv } from "@/platform/env";
import { createJobs } from "@/platform/jobs";
import { createLogger } from "@/platform/logger";
import { relayOutbox } from "@/platform/outbox";
import { systemActor } from "@/platform/actor";
import { newId } from "@/platform/ids";

import {
  efacturaRunner,
  paidTotalsCheck,
  generatePeriodHandler,
  refreshInputsHandler,
  renderPdfHandler,
} from "./handlers/billing";
import {
  commitBankImportHandler,
  ingestBankFileHandler,
  matchBankLinesHandler,
} from "./handlers/bank";
import { COMPANYDIR_SYNC, companydirSyncHandler } from "./handlers/companydir";
import {
  BANK_RATES,
  BANK_RATES_CRON,
  bankRatesHandler,
  EXCHANGE_RATES,
  officialRatesHandler,
} from "./handlers/currency";
import { notifyNewsPublishersHandler } from "./handlers/news";
import { answerQuestionHandler, assistantWorker, speakAnswerHandler } from "./handlers/assistant";
import { checkLineHandler, connectCallHandler } from "./handlers/secretary";
import { partSearchHandler, partSearchWorker } from "./handlers/part-search";
import { supplierAnswerHandler } from "./handlers/supplier-answer";
import { notifySuggestionManagersHandler } from "./handlers/suggestions";
import { TENDERS_SYNC, tendersSyncHandler } from "./handlers/tenders";
import { markQrPrintedHandler, purgePrintPayloadsNow } from "./handlers/printing";
import { type PrintGateway, startPrintGateway } from "./print-gateway/gateway";
import {
  connectMailboxHandler,
  fetchAttachmentsHandler,
  modifyMailHandler,
  revokeMailboxHandler,
  sendMailHandler,
  sweepStuckMail,
  syncMailboxHandler,
  syncRoundHandler,
} from "./handlers/mail";
import {
  eraseFileHandler,
  rescanHandler,
  scanFileHandler,
  verifyUploadHandler,
} from "./handlers/documents";
import { PURGE_BIN_QUEUE, purgeBinHandler } from "./handlers/files";
import {
  alertAdmins,
  deliverHandler,
  pushHandler,
  pushSendHandler,
} from "./handlers/notifications";
import {
  linkProcurementHandler,
  notifyRequestCreatedHandler,
  procurementHistoryHandler,
  requestFromSparePartHandler,
} from "./handlers/procurement";
import { commitImportHandler, validateImportHandler } from "./handlers/register-import";
import { pinLookupHandler } from "./handlers/register-pins";
import {
  contractRegisteredHandler,
  linkProjectHandler,
  milestonesDueHandler,
  notifyOfferSubmittedHandler,
  projectFromOfferHandler,
  renderOfferPdfHandler,
} from "./handlers/sales";
import { NIGHTLY, refreshReportsHandler } from "./handlers/reporting";
import { visitRecordedHandler } from "./handlers/roster";
import {
  fetchMediaHandler,
  structureHandler,
  visitStatusHandler,
  understandHandler,
  transcribeHandler,
  processUpdateHandler,
  registerBot,
  sendHandler,
  bellNoticeHandler,
  taskNoticeHandler,
} from "./handlers/telegram";
import { transcribeVisitHandler } from "./handlers/servicing";
import { qrReader } from "@/composition/qr-reader";
import { QUEUES } from "./queues";
import { subscribersOf } from "./subscriptions";

/**
 * An idle relay looks for new outbox rows this often. A bot reply crosses
 * the outbox two or three times (update, words read, message sent), so each
 * wait adds up in the chat (Max 2026-12-14: "slow replies").
 */
const RELAY_INTERVAL_MS = 250;
/** The bot's queues are polled at pg-boss's fastest (default 2 s): a person waits on them. */
const CHAT_POLL = { pollingIntervalSeconds: 0.5 } as const;
/** Someone waits on these too: an opened attachment, a message being sent. */
const WAITED_FOR = { pollingIntervalSeconds: 1 } as const;
const SWEEP_INTERVAL_MS = 10 * 60_000;
const EFACTURA_TICK_MS = 2 * 60_000;

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const log = createLogger({ level: env.LOG_LEVEL }).child({ process: "worker" });
  const pool = new Pool(poolConfig(env.DATABASE_URL));
  const db = drizzle(pool);
  const boss = createJobs(env.DATABASE_URL, { supervise: true, schedule: true });
  boss.on("error", (error) => log.error({ err: error }, "pg-boss error"));
  await boss.start();

  const mailer = mailerFromEnv(env);
  const box = secretBoxFromEnv(env);
  const retryLimit = QUEUES.find((q) => q.name === "notifications.deliver")!.retryLimit;
  const storage = storageFromEnv(env);
  const handle = deliverHandler(db, { mailer, box, storage, sms: smsGateway }, retryLimit);
  await boss.work("notifications.deliver", async ([job]) => {
    if (!job) return;
    const outcome = await handle(job);
    log.info({ jobId: job.id, outcome }, "delivery handled");
  });

  const markQrPrinted = markQrPrintedHandler(db);
  await boss.work("register.qr.mark-printed", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await markQrPrinted(job) }, "printed stickers marked");
  });

  const validateLimit = QUEUES.find((q) => q.name === "register.import.validate")!.retryLimit;
  const validateImport = validateImportHandler(db, storage, validateLimit);
  await boss.work("register.import.validate", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await validateImport(job) }, "import validated");
  });
  const commitLimit = QUEUES.find((q) => q.name === "register.import.commit")!.retryLimit;
  const commitImport = commitImportHandler(db, commitLimit, { periodLock });
  await boss.work("register.import.commit", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await commitImport(job) }, "import commit handled");
  });
  const lookupPins = pinLookupHandler(db, geocoderFromEnv(env));
  await boss.work("register.location.lookup", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await lookupPins(job) }, "pin lookup handled");
  });
  const bankDeps = { storage, parsers: statementParsers };
  const ingestLimit = QUEUES.find((q) => q.name === "bank.ingest-file")!.retryLimit;
  const ingestBankFile = ingestBankFileHandler(db, bankDeps, ingestLimit);
  await boss.work("bank.ingest-file", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await ingestBankFile(job) }, "bank statement parsed");
  });
  const bankCommitLimit = QUEUES.find((q) => q.name === "bank.commit-import")!.retryLimit;
  const commitBankFile = commitBankImportHandler(db, bankDeps, bankCommitLimit);
  await boss.work("bank.commit-import", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await commitBankFile(job) }, "bank import commit handled");
  });
  const matchBankLines = matchBankLinesHandler(db);
  await boss.work("bank.match", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await matchBankLines(job) }, "bank lines matched");
  });
  const notifyRequestCreated = notifyRequestCreatedHandler(db);
  await boss.work("procurement.notify-created", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await notifyRequestCreated(job) }, "request notice sent");
  });
  const notifySuggestionManagers = notifySuggestionManagersHandler(db);
  const notifyNewsPublishers = notifyNewsPublishersHandler(db);
  await boss.work("news.notify-publishers", async ([job]) => {
    if (!job) return;
    log.info(
      { jobId: job.id, outcome: await notifyNewsPublishers(job) },
      "news proposal notice sent",
    );
  });
  await boss.work("suggestions.notify-managers", async ([job]) => {
    if (!job) return;
    log.info(
      { jobId: job.id, outcome: await notifySuggestionManagers(job) },
      "suggestion notice sent",
    );
  });
  const notifySubmitted = notifyOfferSubmittedHandler(db);
  await boss.work("sales.notify-offer-submitted", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await notifySubmitted(job) }, "offer notice sent");
  });
  const projectFromOffer = projectFromOfferHandler(db);
  await boss.work("projects.from-offer", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await projectFromOffer(job) }, "approved offer handled");
  });
  const visitRecorded = visitRecordedHandler(db);
  await boss.work(VISIT_RECORDED_SUBSCRIBER, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await visitRecorded(job) }, "visit into roster");
  });
  const bellNotice = bellNoticeHandler(db, { appUrl: env.APP_URL });
  await boss.work("telegram.bell-notice", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await bellNotice(job) }, "bell notice to Telegram");
  });
  // Pushes (ADR-119): without keys the jobs finish at once and nothing is sent.
  const pushGateway = pushGatewayFromEnv(env);
  const expectedKey = expectedPushPublicKey(env);
  if (expectedKey) log.warn({ expectedKey }, "VAPID_PUBLIC_KEY does not match the private key");
  const push = pushHandler(db);
  await boss.work("notifications.push", WAITED_FOR, async ([job]) => {
    if (!job || !pushGateway) return;
    log.info({ jobId: job.id, outcome: await push(job) }, "bell notice to devices");
  });
  const pushSend =
    pushGateway && env.APP_URL
      ? pushSendHandler(db, { gateway: pushGateway, appUrl: env.APP_URL })
      : null;
  await boss.work("notifications.push-send", WAITED_FOR, async ([job]) => {
    if (!job || !pushSend) return;
    log.info({ jobId: job.id, ...(await pushSend(job)) }, "push sent");
  });
  const taskNotice = taskNoticeHandler(db);
  await boss.work("telegram.task-notice", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await taskNotice(job) }, "task notice to Telegram");
  });
  const linkProject = linkProjectHandler(db);
  await boss.work("sales.link-project", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await linkProject(job) }, "contract project linked");
  });
  const contractRegistered = contractRegisteredHandler(db);
  await boss.work("projects.contract-registered", async ([job]) => {
    if (!job) return;
    log.info(
      { jobId: job.id, outcome: await contractRegistered(job) },
      "contract registration recorded",
    );
  });
  const milestonesDue = milestonesDueHandler(db);
  await boss.work("sales.milestones-due", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await milestonesDue(job) }, "milestones checked");
  });
  const requestFromPart = requestFromSparePartHandler(db);
  await boss.work("procurement.from-spare-part", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await requestFromPart(job) }, "spare part request handled");
  });
  const linkProcurement = linkProcurementHandler(db);
  await boss.work("servicing.link-procurement", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await linkProcurement(job) }, "spare part linked");
  });
  const procurementHistory = procurementHistoryHandler(db);
  await boss.work("projects.procurement-history", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await procurementHistory(job) }, "project history noted");
  });
  const verifyLimit = QUEUES.find((q) => q.name === "documents.upload.verify")!.retryLimit;
  const verify = verifyUploadHandler(db, storage, verifyLimit);
  await boss.work("documents.upload.verify", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await verify(job) }, "upload verified");
  });
  const scanner = scannerFromEnv(env);
  if (!scanner) log.warn("CLAMD_URL is not set: files are served without a malware scan");
  const scanDeps = { storage, scanner };
  const scan = scanFileHandler(db, scanDeps);
  await boss.work("documents.scan-file", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await scan(job) }, "file scanned");
  });
  const erase = eraseFileHandler(db, storage);
  await boss.work(ERASE_SUBSCRIBER, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await erase(job) }, "file bytes deleted");
  });
  const purgeBin = purgeBinHandler(db, env.FILES_BIN_PURGE);
  await boss.work(PURGE_BIN_QUEUE, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await purgeBin(job)) }, "bin of Files purged");
  });
  await boss.schedule(PURGE_BIN_QUEUE, "15 3 * * *", null, { tz: "Europe/Chisinau" });
  const rescan = rescanHandler(db, scanDeps);
  await boss.work(RESCAN_QUEUE, async ([job]) => {
    if (!job) return;
    const run = await rescan(job);
    log.info({ jobId: job.id, ...run }, "older files scanned");
    if (run.next) await boss.send(RESCAN_QUEUE, { after: run.next });
  });
  // Files stored before ClamAV (or whose scan job was lost) are scanned once a scanner exists.
  if (scanner) await boss.send(RESCAN_QUEUE, {}, { singletonKey: "rescan" });

  // The CRM assistant (ADR-105): someone waits for the answer, so it polls like the chats.
  const answerQuestion = answerQuestionHandler(db, {
    model: assistantModelFromEnv(env),
    transcriber: questionTranscriberFromEnv(env),
  });
  const speakAnswer = speakAnswerHandler(db, {
    speaker: speakerFromEnv(env),
    onError: (error) => log.warn({ err: error }, "assistant answer not read aloud"),
  });
  await boss.work("assistant.speak", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await speakAnswer(job) }, "assistant answer read aloud");
  });
  await boss.work("assistant.answer", { ...CHAT_POLL, localConcurrency: 2 }, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await answerQuestion(job) }, "assistant question handled");
  });
  // A call to the secretary (ADR-123): the caller hears it ringing until the line is there.
  const voiceProvider = voiceProviderFromEnv(env);
  const connectToSecretary = connectCallHandler(db, {
    provider: voiceProvider,
    voiceUrl: env.VOICE_PUBLIC_URL,
    onError: (error) => log.warn({ err: error }, "no line to the secretary"),
  });
  await boss.work("secretary.connect", { ...CHAT_POLL, localConcurrency: 2 }, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await connectToSecretary(job) }, "secretary call handled");
  });
  const checkSecretaryLine = checkLineHandler(db, { provider: voiceProvider });
  await boss.work("secretary.check-line", async ([job]) => {
    if (!job) return;
    log.warn({ jobId: job.id, line: await checkSecretaryLine(job) }, "secretary call unanswered");
  });
  // Web search for a part (ADR-108): a buyer waits for it.
  const partModels = partSearchModelsFromEnv(env);
  const searchPart = partSearchHandler(db, { models: partModels });
  await boss.work("procurement.part-search", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await searchPart(job) }, "part search handled");
  });
  // A supplier's pasted answer (ADR-109): a buyer waits for it too.
  const readAnswer = supplierAnswerHandler(db, { reader: partModels?.sorter });
  await boss.work("procurement.read-answer", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await readAnswer(job) }, "supplier answer handled");
  });
  // Telegram bot (M5, ADR-063). Updates are stored either way; without a token nothing is sent.
  const structurer = structurerFromEnv(env);
  const transcriber = transcriberFromEnv(env);
  const processTelegram = processUpdateHandler(db, {
    understands: structurer !== undefined,
    hears: transcriber !== undefined,
    servicing: { periodLock },
  });
  await boss.work("telegram.process-update", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await processTelegram(job)) }, "telegram update processed");
  });
  // Voice notes and report sorting (M5 phase 6): without keys, reports reach the office unsorted.
  const transcribe = transcribeHandler(db, { storage, transcriber });
  // A visit's voice notes from the phone or CRM form (2026-12-14), the same speech-to-text.
  const transcribeVisit = transcribeVisitHandler(db, { storage, transcriber });
  await boss.work("servicing.transcribe", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await transcribeVisit(job)) }, "visit voice note handled");
  });
  await boss.work("telegram.transcribe", { ...CHAT_POLL, localConcurrency: 2 }, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await transcribe(job)) }, "telegram voice handled");
  });
  const structure = structureHandler(db, { structurer, servicing: { periodLock } });
  await boss.work("telegram.structure", { ...CHAT_POLL, localConcurrency: 2 }, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await structure(job)) }, "telegram report sorted");
  });
  const visitStatus = visitStatusHandler(db, { structurer });
  await boss.work("telegram.visit-status", CHAT_POLL, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await visitStatus(job)) }, "telegram visit status read");
  });
  // Report words read before the lift is known (Max: "as a real human engineer").
  const understand = understandHandler(db, { understander: structurer });
  await boss.work("telegram.understand", { ...CHAT_POLL, localConcurrency: 2 }, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await understand(job)) }, "telegram words understood");
  });
  await boss.work("telegram.idle-reminder", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, sent: await sendIdleReminders(db) }, "telegram reminders queued");
  });
  // Every morning at 09:00 Chisinau (F8); the messages wait in the outbox without a bot token.
  await boss.schedule("telegram.idle-reminder", "0 9 * * *", null, { tz: "Europe/Chisinau" });
  await boss.work("servicing.ups-reminder", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await sendUpsReminders(db)) }, "UPS discharge reminders sent");
  });
  await boss.schedule("servicing.ups-reminder", "5 9 * * *", null, { tz: "Europe/Chisinau" });
  await boss.work("tasks.reminders", async ([job]) => {
    if (!job) return;
    const sent = await sendDueReminders(db, {
      onError: (reminderId, error) => log.error({ reminderId, err: error }, "task reminder failed"),
    });
    log.info({ jobId: job.id, sent }, "task reminders sent");
  });
  // Every 15 minutes; the job itself keeps to 08:00 to 20:00 Chisinau (ADR-083).
  await boss.schedule("tasks.reminders", "*/15 * * * *", null, { tz: "Europe/Chisinau" });
  await boss.work("tasks.calendar-reminders", async ([job]) => {
    if (!job) return;
    const sent = await sendCalendarReminders(db, {
      onError: (itemId, error) => log.error({ itemId, err: error }, "calendar reminder failed"),
    });
    if (sent > 0) log.info({ jobId: job.id, sent }, "calendar reminders sent");
  });
  // Every minute (ADR-099): reminders come at the time each person chose, 5 minutes before too.
  await boss.schedule("tasks.calendar-reminders", "* * * * *", null, { tz: "Europe/Chisinau" });
  const telegram = telegramFromEnv(env);
  if (telegram) {
    const send = sendHandler(db, telegram);
    await boss.work("telegram.send", CHAT_POLL, async ([job]) => {
      if (!job) return;
      log.info({ jobId: job.id, ...(await send(job)) }, "telegram message handled");
    });
    const fetchFile = fetchMediaHandler(db, {
      gateway: telegram,
      storage,
      maxDownloadBytes: telegramDownloadLimit(env),
      qrReader: qrReader(),
    });
    await boss.work(
      "telegram.fetch-media",
      { ...CHAT_POLL, localConcurrency: 2 },
      async ([job]) => {
        if (!job) return;
        log.info({ jobId: job.id, ...(await fetchFile(job)) }, "telegram media handled");
      },
    );
    if (env.APP_URL?.startsWith("https://") && env.TELEGRAM_WEBHOOK_SECRET) {
      registerBot(telegram, { appUrl: env.APP_URL, secret: env.TELEGRAM_WEBHOOK_SECRET })
        .then((url) => log.info({ url }, "telegram webhook registered"))
        .catch((error: unknown) =>
          log.error({ err: error }, "telegram webhook registration failed"),
        );
    } else {
      log.warn(
        "APP_URL (https) or TELEGRAM_WEBHOOK_SECRET missing: the telegram webhook is not registered",
      );
    }
  } else {
    log.warn("TELEGRAM_BOT_TOKEN is not set: the bot sends nothing");
  }

  const generate = generatePeriodHandler(db);
  await boss.work("billing.period.generate", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await generate(job) }, "billing month generated");
  });
  const refresh = refreshInputsHandler(db);
  await boss.work("billing.inputs.refresh", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await refresh(job) }, "billing inputs refreshed");
  });
  // Created on first use: a worker without GOTENBERG_URL still runs its other queues.
  let renderer: PdfRenderer | undefined;
  const lazyRenderer: PdfRenderer = {
    render: (html, options) => (renderer ??= pdfRendererFromEnv(env)).render(html, options),
  };
  const renderPdf = renderPdfHandler(db, { storage, renderer: lazyRenderer });
  await boss.work("billing.statement.render-pdf", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, outcome: await renderPdf(job) }, "statement PDF handled");
  });
  const renderOffer = renderOfferPdfHandler(db, {
    storage,
    renderer: lazyRenderer,
    vat: vatPolicy,
    supplier: supplierDetails,
  });
  await boss.work("sales.offer.render-pdf", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await renderOffer(job)) }, "offer PDF handled");
  });

  const efactura = efacturaRunner(db, { factory: efacturaFactoryFromEnv(env), box });
  const refreshLimit = QUEUES.find((q) => q.name === "reporting.refresh")!.retryLimit;
  const refreshViews = refreshReportsHandler(db, refreshLimit);
  await boss.work("reporting.refresh", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, ...(await refreshViews(job)) }, "reporting refresh handled");
  });
  // Nightly at 02:30 Chisinau; pg-boss keeps one schedule per name (re-registering updates it).
  await boss.schedule("reporting.refresh", "30 2 * * *", NIGHTLY, { tz: "Europe/Chisinau" });

  // Mail (ADR-065, ADR-112): only when a provider is configured (MAIL_GATEWAY != off).
  const mailServers = mailServersFromEnv(env);
  if (mailServers) {
    const mailDeps = { box, ...mailServers };
    const connectMailbox = connectMailboxHandler(db, mailDeps);
    await boss.work("mail.connect", async ([job]) => {
      if (!job) return;
      log.info({ jobId: job.id, outcome: await connectMailbox(job) }, "mailbox connect handled");
    });
    const revokeMailbox = revokeMailboxHandler(db, mailDeps);
    await boss.work("mail.revoke", async ([job]) => {
      if (!job) return;
      log.info({ jobId: job.id, outcome: await revokeMailbox(job) }, "mailbox token revoked");
    });
    const modifyMail = modifyMailHandler(db, mailDeps);
    await boss.work("mail.modify", async ([job]) => {
      if (!job) return;
      log.info({ jobId: job.id, outcome: await modifyMail(job) }, "mail change applied");
    });
    const enqueueSync = (mailboxId: string) =>
      boss.send("mail.sync", { mailboxId }, { singletonKey: mailboxId });
    const fetchAttachments = fetchAttachmentsHandler(db, { ...mailDeps, storage });
    await boss.work("mail.fetch-attachments", WAITED_FOR, async ([job]) => {
      if (!job) return;
      log.info({ jobId: job.id, ...(await fetchAttachments(job)) }, "mail attachments handled");
    });
    const sendLimit = QUEUES.find((q) => q.name === "mail.send")!.retryLimit;
    const sendMail = sendMailHandler(db, { ...mailDeps, storage, sync: enqueueSync }, sendLimit);
    await boss.work("mail.send", { ...WAITED_FOR, includeMetadata: true }, async ([job]) => {
      if (!job) return;
      const result = await sendMail(job);
      log[result.outcome === "failed" ? "warn" : "info"](
        { jobId: job.id, ...result },
        "mail message handled",
      );
    });
    const syncRound = syncRoundHandler(db, enqueueSync, newId);
    await boss.work("mail.sync-round", async ([job]) => {
      if (!job) return;
      log.debug({ jobId: job.id, ...(await syncRound()) }, "mail sync round");
    });
    const syncMailbox = syncMailboxHandler(
      db,
      { ...mailDeps, addressBook: clientAddressBook, folderStates: new Map() },
      newId,
    );
    await boss.work("mail.sync", async ([job]) => {
      if (!job) return;
      // Counts and codes only: no addresses, subjects or bodies in the log.
      const result = await syncMailbox(job);
      const quiet =
        result.outcome === "skipped" ||
        (result.outcome === "synced" &&
          result.imported + result.updated + result.removed + result.skipped === 0);
      log[quiet ? "debug" : "info"]({ jobId: job.id, ...result }, "mailbox synced");
    });
    await boss.schedule("mail.sync-round", "* * * * *", null);
  } else {
    await boss.unschedule("mail.sync-round").catch(() => undefined);
  }

  const syncLog = log.child({ queue: COMPANYDIR_SYNC });
  const syncCompanies = companydirSyncHandler(db, {
    source: registerSourceFromEnv(env),
    storage,
    log: syncLog,
  });
  await boss.work(COMPANYDIR_SYNC, async ([job]) => {
    if (!job) return;
    const result = await syncCompanies(job);
    syncLog.info(
      {
        jobId: job.id,
        ...("runs" in result
          ? { runs: result.runs.map((r) => ({ runId: r.runId, phase: r.phase, error: r.error })) }
          : result),
      },
      "company register sync job done",
    );
  });
  // env.ts validates the cron (five fields, at most hourly); a schedule pg-boss still
  // refuses is logged, and the worker keeps running without the weekly check.
  try {
    if (env.COMPANYDIR_SYNC_CRON) {
      await boss.schedule(COMPANYDIR_SYNC, env.COMPANYDIR_SYNC_CRON, null, {
        tz: "Europe/Chisinau",
      });
    } else {
      await boss.unschedule(COMPANYDIR_SYNC);
    }
  } catch (error) {
    log.error({ err: error }, "company register sync schedule not set");
  }

  // The National Bank's rates (ADR-107): once a day, and at start for a missing day.
  const rateFeed = exchangeRateFeedFromEnv(env);
  if (rateFeed) {
    const ratesLog = log.child({ queue: EXCHANGE_RATES });
    const readRates = officialRatesHandler(db, { feed: rateFeed });
    await boss.work(EXCHANGE_RATES, async ([job]) => {
      if (job) ratesLog.info({ jobId: job.id, ...(await readRates()) }, "exchange rates read");
    });
  }
  try {
    if (rateFeed) {
      await boss.schedule(EXCHANGE_RATES, "15 6 * * *", null, { tz: "Europe/Chisinau" });
      await boss.send(EXCHANGE_RATES, {});
    } else {
      await boss.unschedule(EXCHANGE_RATES);
    }
  } catch (error) {
    log.error({ err: error }, "exchange rates schedule not set");
  }

  // Our bank's rates (ADR-110): every working hour, and at start; without a key accounting types them.
  const bankFeed = bankRateFeedFromEnv(env);
  if (bankFeed) {
    const bankLog = log.child({ queue: BANK_RATES });
    const readBank = bankRatesHandler(db, { feed: bankFeed });
    await boss.work(BANK_RATES, async ([job]) => {
      if (job) bankLog.info({ jobId: job.id, ...(await readBank()) }, "bank rates read");
    });
  }
  try {
    if (bankFeed) {
      await boss.schedule(BANK_RATES, BANK_RATES_CRON, null, { tz: "Europe/Chisinau" });
      await boss.send(BANK_RATES, {});
    } else {
      await boss.unschedule(BANK_RATES);
    }
  } catch (error) {
    log.error({ err: error }, "bank rates schedule not set");
  }

  // Public tenders (ADR-095): once a day (Max 2026-12-19), plus "Run Now".
  const tenderFeed = tenderFeedFromEnv(env);
  if (tenderFeed) {
    const tendersLog = log.child({ queue: TENDERS_SYNC });
    const syncTenders = tendersSyncHandler(db, { feed: tenderFeed });
    await boss.work(TENDERS_SYNC, async ([job]) => {
      if (!job) return;
      const result = await syncTenders(job);
      if (result.outcome === "failed")
        tendersLog.warn({ jobId: job.id, ...result }, "tenders sync failed");
      else tendersLog.info({ jobId: job.id, ...result }, "tenders sync job done");
    });
  }
  try {
    if (tenderFeed) {
      await boss.schedule(TENDERS_SYNC, env.TENDERS_SYNC_CRON, null, { tz: "Europe/Chisinau" });
    } else {
      await boss.unschedule(TENDERS_SYNC);
    }
  } catch (error) {
    log.error({ err: error }, "tenders sync schedule not set");
  }

  await boss.work("billing.efactura.post", async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, run: await efactura.post(job) }, "e-Factura uploads handled");
  });
  const efacturaTimer = setInterval(() => {
    efactura
      .tick(crypto.randomUUID())
      .then((run) => {
        if ("uploads" in run && (run.uploads.posted || run.sync.checked)) {
          log.info(run, "e-Factura tick");
        }
      })
      .catch((error: unknown) => log.error({ err: error }, "e-Factura tick failed"));
  }, EFACTURA_TICK_MS);

  let stopping = false;
  const relayLoop = (async () => {
    while (!stopping) {
      try {
        const { published, failed } = await relayOutbox(db, boss, subscribersOf, {
          logger: log,
          onGiveUp: alertAdmins,
        });
        if (published || failed) log.info({ published, failed }, "outbox relayed");
        if (published === 0) await sleep(RELAY_INTERVAL_MS);
      } catch (error) {
        log.error({ err: error }, "outbox relay failed");
        await sleep(RELAY_INTERVAL_MS * 5);
      }
    }
  })();

  const sweep = setInterval(() => {
    expireStaleDeliveries(db)
      .then((expired) => expired && log.warn({ expired }, "stale deliveries expired"))
      .catch((error: unknown) => log.error({ err: error }, "delivery sweep failed"));
    sweepStaleUploads(db, storage)
      .then((swept) => swept && log.warn({ swept }, "abandoned uploads rejected"))
      .catch((error: unknown) => log.error({ err: error }, "upload sweep failed"));
    failStaleBankImports(
      db,
      systemActor("worker:bank.import", ["bank.import"], { requestId: newId() }),
    )
      .then((failed) => failed && log.warn({ failed }, "stale bank imports failed"))
      .catch((error: unknown) => log.error({ err: error }, "bank import sweep failed"));
    sweepStuckMail(db, newId())
      .then((failed) => failed && log.warn({ failed }, "unsent mail marked failed"))
      .catch((error: unknown) => log.error({ err: error }, "unsent mail sweep failed"));
    sweepExpiredOauthCodes(db)
      .then((swept) => swept && log.info({ swept }, "expired mail codes deleted"))
      .catch((error: unknown) => log.error({ err: error }, "mail code sweep failed"));
    sweepTelegramInbox(db)
      .then((cleared) => cleared && log.info({ cleared }, "old telegram payloads cleared"))
      .catch((error: unknown) => log.error({ err: error }, "telegram inbox sweep failed"));
    sweepUnstructuredReports(db)
      .then((handed) => handed && log.warn({ handed }, "unsorted telegram reports sent to review"))
      .catch((error: unknown) => log.error({ err: error }, "telegram report sweep failed"));
    sweepAssistant(db, assistantWorker(newId()))
      .then(
        (done) =>
          (done.failed || done.deleted || done.erased) &&
          log.info(done, "assistant questions swept"),
      )
      .catch((error: unknown) => log.error({ err: error }, "assistant sweep failed"));
    sweepSecretary(db, secretaryWorker(newId()))
      .then((done) => (done.ended || done.deleted) && log.info(done, "secretary calls swept"))
      .catch((error: unknown) => log.error({ err: error }, "secretary sweep failed"));
    sweepPartSearches(db, partSearchWorker(newId()))
      .then((done) => (done.failed || done.deleted) && log.info(done, "part searches swept"))
      .catch((error: unknown) => log.error({ err: error }, "part search sweep failed"));
    sweepSupplierAnswers(db, partSearchWorker(newId()))
      .then((done) => (done.failed || done.erased) && log.info(done, "supplier answers swept"))
      .catch((error: unknown) => log.error({ err: error }, "supplier answer sweep failed"));
    purgePrintPayloadsNow(db)
      .then((cleared) => cleared && log.info({ cleared }, "old print jobs' ZPL cleared"))
      .catch((error: unknown) => log.error({ err: error }, "print payload sweep failed"));
  }, SWEEP_INTERVAL_MS);

  // Zebra printers and the demo printer connect here (ADR-072); PRINT_GATEWAY_PORT=0 turns it off.
  let printGateway: PrintGateway | null = null;
  if (env.PRINT_GATEWAY_PORT > 0) {
    try {
      printGateway = await startPrintGateway({
        db,
        port: env.PRINT_GATEWAY_PORT,
        log: log.child({ component: "print-gateway" }),
        ipHeader: env.CLIENT_IP_HEADER,
        demoKey: env.BETTER_AUTH_SECRET,
      });
    } catch (error) {
      log.error({ err: error }, "print gateway not started");
    }
  }

  // Every minute: a voice report never heard still gets its "which lift?" question.
  const unheardSweep = setInterval(() => {
    sweepUnheardVoices(db)
      .then((asked) => asked && log.warn({ asked }, "unheard voice notes asked about"))
      .catch((error: unknown) => log.error({ err: error }, "unheard voice sweep failed"));
  }, 60_000);
  // Every 30 s: a visit with only photos or videos a minute old is asked for the problem (ADR-087).
  const wordlessSweep = setInterval(() => {
    sweepWordlessMedia(db)
      .then((asked) => asked && log.info({ asked }, "wordless photos asked about"))
      .catch((error: unknown) => log.error({ err: error }, "wordless media sweep failed"));
  }, 30_000);
  // Every minute: a visit open 30 minutes reminds its technician, 08:00 to 20:00 (T2).
  const openVisitSweep = setInterval(() => {
    sweepOpenVisits(db)
      .then((sent) => sent && log.info({ sent }, "open visit reminders queued"))
      .catch((error: unknown) => log.error({ err: error }, "open visit sweep failed"));
    // From 20:00 Chisinau the day's open visits close themselves (bot v2, ADR-091).
    sweepAutoClose(db)
      .then((closed) => closed && log.info({ closed }, "open visits closed at 20:00"))
      .catch((error: unknown) => log.error({ err: error }, "auto close sweep failed"));
    // A closed visit's chat keeps only its card (bot v2, ADR-091).
    sweepVisitChats(db)
      .then((cleaned) => cleaned && log.info({ cleaned }, "closed visit chats cleaned"))
      .catch((error: unknown) => log.error({ err: error }, "visit chat sweep failed"));
    // Notices held for quiet hours, "N more" after a burst, 30-day cleanup (ADR-097).
    sweepNotices(db, { appUrl: env.APP_URL })
      .then((done) => (done.released || done.summaries) && log.info(done, "telegram notices swept"))
      .catch((error: unknown) => log.error({ err: error }, "telegram notice sweep failed"));
    // The same for pushes, and devices not seen for 60 days (ADR-119).
    if (pushGateway) {
      sweepPush(db)
        .then((d) => (d.released || d.summaries || d.unseen) && log.info(d, "pushes swept"))
        .catch((error: unknown) => log.error({ err: error }, "push sweep failed"));
    }
  }, 60_000);

  // Once a night (from 02:00 Chisinau), checked hourly; one worker runs it.
  let checkedOn = "";
  const nightly = setInterval(() => {
    const now = new Date();
    const today = todayInChisinau(now);
    if (checkedOn === today || chisinauHour(now) < 2) return;
    checkedOn = today;
    paidTotalsCheck(db, crypto.randomUUID())
      .then((r) => (r.mismatched ? log.warn(r, "paid totals drifted") : undefined))
      .catch((error: unknown) => log.error({ err: error }, "paid totals check failed"));
  }, 60 * 60_000);

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    clearInterval(sweep);
    clearInterval(unheardSweep);
    clearInterval(wordlessSweep);
    clearInterval(openVisitSweep);
    clearInterval(efacturaTimer);
    clearInterval(nightly);
    await efactura.idle();
    await printGateway?.close();
    log.info({ signal }, "worker stopping");
    await relayLoop;
    await boss.stop({ graceful: true, timeout: 20_000 });
    mailer.close();
    storage.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  log.info({ queues: QUEUES.map((q) => q.name) }, "worker started");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

main().catch((error: unknown) => {
  console.error("worker failed to start:", error instanceof Error ? error.message : error);
  process.exit(1);
});
