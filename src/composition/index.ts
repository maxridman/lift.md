import { createAspRegisterSource } from "@/integrations/asp/asp-register-source";
import { fincombankXml } from "@/integrations/bankfeed/file/fincombank-xml";
import { createFakeEFactura } from "@/integrations/efactura/fake";
import { createSoapEFactura } from "@/integrations/efactura/soap";
import { createFakeGmail } from "@/integrations/gmail/fake";
import { createGmailGateway } from "@/integrations/gmail/gmail";
import { createClamdScanner, parseClamdUrl } from "@/integrations/clamav/clamd";
import type {
  AssistantModel,
  Speaker,
  Transcriber as QuestionTranscriber,
} from "@/modules/assistant";
import { createElevenLabsSpeaker } from "@/integrations/elevenlabs/speech";
import { createElevenLabsVoice } from "@/integrations/elevenlabs/voice-engine";
import { createClaudeTalker } from "@/integrations/anthropic/talk";
import type { TalkModel, VoiceProvider } from "@/modules/secretary";
import { createClaudeAssistant } from "@/integrations/anthropic/assistant";
import { createClaudeWebSearch } from "@/integrations/anthropic/web-search";
import { createClaudeStructurer } from "@/integrations/anthropic/structurer";
import { createScribeTranscriber } from "@/integrations/elevenlabs/scribe";
import { createBotApiGateway } from "@/integrations/telegram/bot-api";
import { createGotenbergRenderer } from "@/integrations/gotenberg/gotenberg";
import { createNominatimGeocoder } from "@/integrations/nominatim/nominatim";
import { createBankRates } from "@/integrations/allratestoday/bank-rates";
import { createBnmRates } from "@/integrations/bnm/bnm-rates";
import { createFakeTenderFeed } from "@/integrations/mtender/fake";
import { createMtenderFeed } from "@/integrations/mtender/mtender-feed";
import { createS3BackupArchive } from "@/integrations/s3/backup-archive";
import { createS3Storage } from "@/integrations/s3/s3-storage";
import { createSmsMdSender } from "@/integrations/smsmd/sms-md";
import { createSmtpMailer } from "@/integrations/smtp/smtp-mailer";
import { vapidPublicKeyOf } from "@/integrations/webpush/keys";
import { createWebPushGateway } from "@/integrations/webpush/web-push";
import { createFakeZoho } from "@/integrations/zoho/fake";
import { createZohoGateway } from "@/integrations/zoho/zoho";
import type { StatementFileParser } from "@/modules/bank";
import type { PartSearchModels } from "@/modules/procurement";
import {
  contractActsFrom,
  documentSupplier,
  type EFacturaGatewayFactory,
  isLockedFrom,
  lateBillingMonth,
  projectWorkVatRule,
  statementPaidAmounts,
  vatRuleBasis,
} from "@/modules/billing";
import {
  changesForIdnos,
  getCompanyByIdno,
  type RegisterSource,
  searchCompanies,
} from "@/modules/companydir";
import type { BackupArchive } from "@/modules/backups";
import type { FileAccess, MalwareScanner, ObjectStorage, PdfRenderer } from "@/modules/documents";
import { getOwnContact, getOwnEmail, listMailContacts } from "@/modules/identity";
import {
  type ClientAddressBook,
  type ConnectDeps,
  type ImapGateway,
  MAIL_PROVIDERS,
  type MailboxGateway,
  type MailProvider,
  type StaffContacts,
} from "@/modules/mail";
import type { Mailer, PushGateway, SmsGatewayFactory } from "@/modules/notifications";
import {
  type CompanyLookup,
  type ContractActs,
  type Geocoder,
  type MapTileStore,
  matchClientsByAddress,
  type PeriodLock,
} from "@/modules/register";
import type { ServicingPeriodLock } from "@/modules/servicing";
import {
  CLOUD_FILE_LIMIT,
  type FieldReportStructurer,
  type TelegramGateway,
  type Transcriber,
} from "@/modules/telegram";
import type { CrewPolicy, PrepaymentPolicy } from "@/modules/projects";
import { hasCrew } from "@/modules/roster";
import { signingMilestones, type SupplierDetails, type VatPolicy } from "@/modules/sales";
import type { BankRateFeed, ExchangeRateFeed } from "@/modules/currency";
import type { TenderFeed } from "@/modules/tenders";
import { createSecretBox, parseMasterKeys, type SecretBox } from "@/platform/crypto";
import { type ServerEnv, serverEnv } from "@/platform/env";
import { logger } from "@/platform/logger";

/**
 * Wires ports to adapters from the environment (docs/ARCHITECTURE.md
 * section 4.3). The only place that imports src/integrations.
 */
export function mailerFromEnv(env: ServerEnv): Mailer & { close(): void } {
  if (!env.SMTP_URL || !env.MAIL_FROM) throw new Error("SMTP_URL and MAIL_FROM are required");
  return createSmtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM });
}

export function secretBoxFromEnv(env: ServerEnv): SecretBox {
  if (!env.CREDENTIALS_MASTER_KEY) throw new Error("CREDENTIALS_MASTER_KEY is required");
  return createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY));
}

let webBox: SecretBox | undefined;

/** The web process's secret box (integration settings), created on first use. */
export function appSecretBox(): SecretBox {
  webBox ??= secretBoxFromEnv(serverEnv());
  return webBox;
}

export function storageFromEnv(env: ServerEnv): ReturnType<typeof createS3Storage> {
  if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY || !env.S3_SECRET_KEY) {
    throw new Error("S3_ENDPOINT, S3_ACCESS_KEY and S3_SECRET_KEY are required");
  }
  return createS3Storage({
    endpoint: env.S3_ENDPOINT,
    publicEndpoint: env.S3_PUBLIC_ENDPOINT,
    // The browser PUTs and GETs presigned URLs from the app's own pages only.
    corsOrigins: env.APP_URL ? [new URL(env.APP_URL).origin] : [],
    onCorsError: (err) =>
      logger().warn({ err }, "object storage refused the CORS rules; browser uploads may fail"),
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  });
}

let webStorage: ObjectStorage | undefined;

/** The web process's storage client, created on first use and kept for the process. */
export function appStorage(): ObjectStorage {
  webStorage ??= storageFromEnv(serverEnv());
  return webStorage;
}

let tileStorage: ReturnType<typeof createS3Storage> | undefined;

/**
 * The self-hosted map file (ADR-071 phase 6), or null when MAP_TILES_KEY is
 * unset (the maps then use OpenFreeMap). Reads byte ranges from the bucket.
 */
export function appMapTiles(): MapTileStore | null {
  const env = serverEnv();
  const key = env.MAP_TILES_KEY;
  if (!key) return null;
  tileStorage ??= storageFromEnv(env);
  const storage = tileStorage;
  return { readRange: (start, end) => storage.getRange(key, start, end) };
}

/**
 * The read-only off-site archive for Administration > Backups (ADR-096), or
 * null unless all BACKUP_ARCHIVE_S3_* and BACKUP_PREFIX are set.
 */
export function backupArchiveFromEnv(env: ServerEnv): BackupArchive | null {
  const endpoint = env.BACKUP_ARCHIVE_S3_ENDPOINT;
  const bucket = env.BACKUP_ARCHIVE_S3_BUCKET;
  const accessKeyId = env.BACKUP_ARCHIVE_S3_ACCESS_KEY;
  const secretAccessKey = env.BACKUP_ARCHIVE_S3_SECRET_KEY;
  const prefix = env.BACKUP_PREFIX;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !prefix) return null;
  return createS3BackupArchive({ endpoint, bucket, accessKeyId, secretAccessKey, prefix });
}

let webArchive: BackupArchive | null | undefined;

export function appBackupArchive(): BackupArchive | null {
  if (webArchive === undefined) webArchive = backupArchiveFromEnv(serverEnv());
  return webArchive;
}

export function pdfRendererFromEnv(env: ServerEnv): PdfRenderer {
  if (!env.GOTENBERG_URL) throw new Error("GOTENBERG_URL is required");
  return createGotenbergRenderer({ url: env.GOTENBERG_URL });
}

export const PUBLIC_NOMINATIM = "https://nominatim.openstreetmap.org";

/**
 * The worker's address lookup for map pins (ADR-071): GEOCODER_URL, else the
 * public Nominatim server. It identifies itself by the app's URL, as the
 * Nominatim usage policy asks; no person's name or email is sent.
 */
export function geocoderFromEnv(env: ServerEnv): Geocoder {
  const site = env.APP_URL ? new URL(env.APP_URL).origin : "https://lift.md";
  return createNominatimGeocoder({
    baseUrl: env.GEOCODER_URL ?? PUBLIC_NOMINATIM,
    userAgent: `lift-crm/1.0 (+${site})`,
  });
}

/** The worker's malware scanner, or undefined when `CLAMD_URL` is unset (no scanning, ADR-063). */
export function scannerFromEnv(env: ServerEnv): MalwareScanner | undefined {
  return env.CLAMD_URL ? createClamdScanner(parseClamdUrl(env.CLAMD_URL)) : undefined;
}

let webRenderer: PdfRenderer | undefined;

/** The web process's PDF renderer (QR label sheets are a synchronous download). */
export function appPdfRenderer(): PdfRenderer {
  webRenderer ??= pdfRendererFromEnv(serverEnv());
  return webRenderer;
}

/** Billing's month lock for register and servicing changes (ADR-025): neither may import billing. */
export const periodLock: Required<ServicingPeriodLock> & PeriodLock = {
  isLockedFrom,
  lateBillingMonth,
};

/** What billing holds for a contract, for the register's change of its statement cycle (ADR-113). */
export const contractActs: ContractActs = { from: contractActsFrom };

/**
 * The state register for the client screens (ADR-062): register may not read
 * companydir tables. Each call authorizes `companydir.read` in companydir.
 */
export const companyLookup: CompanyLookup = {
  search: (db, ctx, q, limit = 10) => searchCompanies(db, ctx, { q, limit }),
  byIdno: (db, ctx, idno) => getCompanyByIdno(db, ctx, { idno }),
  changesForIdnos: (db, ctx, idnos) => changesForIdnos(db, ctx, { idnos: [...idnos] }),
};

/** Installation-work VAT for sales offers (ADR-059): sales may not import billing. */
export const vatPolicy: VatPolicy = {
  projectWorkRule: projectWorkVatRule,
  legalBasis: vatRuleBasis,
};

/**
 * A project's prepayment (ADR-080): the sales contract's milestones due on
 * signing, and what is paid against their statements. Projects may not import
 * sales or billing. An unissued milestone counts as unpaid.
 */
export const prepaymentPolicy: PrepaymentPolicy = {
  async prepaymentOf(db, salesContractId) {
    const milestones = await signingMilestones(db, salesContractId);
    if (milestones.length === 0) return null;
    const ids = milestones.flatMap((m) => (m.statementId ? [m.statementId] : []));
    const paid = await statementPaidAmounts(db, ids);
    return milestones.reduce(
      (sum, m) => {
        const got = m.statementId ? (paid.get(m.statementId) ?? 0n) : 0n;
        return {
          requiredBani: sum.requiredBani + m.amountBani,
          paidBani: sum.paidBani + (got < m.amountBani ? got : m.amountBani),
        };
      },
      { requiredBani: 0n, paidBani: 0n },
    );
  },
};

/** Whether a project has an installer on the roster (ADR-081): projects may not import roster. */
export const crewPolicy: CrewPolicy = { hasCrew };

/** The company's printed details for offer PDFs (ADR-059). */
export const supplierDetails: SupplierDetails = { supplier: documentSupplier };

/** Bank statement formats the import understands, tried in order (ADR-057). */
export const statementParsers: readonly StatementFileParser[] = [fincombankXml];

/**
 * Which permission reads each module's files (GET /api/v1/files/{id}).
 * A module whose files are not listed here can't be downloaded this way.
 */
export const fileAccess: FileAccess = {
  servicing: "servicing.read",
  register: "register.import",
  // Lift photos (2026-12-14): seen by everyone who reads the register.
  liftphoto: "register.read",
  // Contract files (ADR-101): office roles, not field roles.
  contracts: "register.contract.files.read",
  // Statement PDFs (M2 phase 8).
  billing: "billing.read",
  // Project and task files (M4 phase 2).
  projects: "projects.read",
  // Opportunity files and vendor specifications (M6 phase 2).
  sales: "sales.read",
  // Telegram report media, for the two review queues (M5 phase 8).
  telegram: ["telegram.review.maintenance", "telegram.review.installation"],
  // Purchase request photos (a spare part's, CRM revision 1): the buyers and who approves parts.
  procurement: ["procurement.read", "servicing.parts.approve"],
  // Declarations of conformity of ordered safety parts (ADR-106 step 1b).
  purchasecert: "procurement.read",
  // Screenshots and voice notes sent with improvement requests (ADR-100): every staff member sees requests.
  suggestions: "suggestions.submit",
  // Pictures of news items (ADR-100): everyone reads the news.
  news: "news.read",
  // Pictures in company notes under help articles (ADR-100 step 6): everyone reads the help.
  help: "help.read",
};

/**
 * The e-Factura adapter for the worker (ADR-054). The fake keeps its drafts
 * for the life of the process; SOAP is built per run from the saved API user.
 */
export function efacturaFactoryFromEnv(env: ServerEnv): EFacturaGatewayFactory {
  if (env.EFACTURA_GATEWAY === "fake") {
    const fake = createFakeEFactura({ signAfterChecks: 2 });
    return { mode: "fake", create: () => fake };
  }
  return {
    mode: "soap",
    create: (credentials) => (credentials ? createSoapEFactura(credentials) : null),
  };
}

/** Which e-Factura route the app shows (no adapter is built in a request). */
export function efacturaMode(): "soap" | "fake" {
  return serverEnv().EFACTURA_GATEWAY;
}

/**
 * The ASP open-data page (ADR-046). The allowed host is pinned here, not
 * taken from the env URL (which env.ts also pins), so a changed variable
 * can't widen what the worker fetches. Tests use the adapter's own
 * `allowedHosts`.
 */
const ASP_ALLOWED_HOSTS = ["www.asp.gov.md"] as const;

export function registerSourceFromEnv(env: ServerEnv): RegisterSource {
  return createAspRegisterSource({
    pageUrl: env.ASP_REGISTER_PAGE_URL,
    allowedHosts: ASP_ALLOWED_HOSTS,
  });
}

/**
 * The public tenders feed (ADR-095), or null when off. The MTender adapter
 * pins its own host; the fake starts empty (demo tenders come from db:seed).
 */
export function tenderFeedFromEnv(env: ServerEnv): TenderFeed | null {
  if (env.TENDER_FEED === "off") return null;
  if (env.TENDER_FEED === "fake") return createFakeTenderFeed();
  return createMtenderFeed();
}

/** The National Bank's daily rates (ADR-107), or null when off; the adapter pins its own host. */
export function exchangeRateFeedFromEnv(env: ServerEnv): ExchangeRateFeed | null {
  return env.EXCHANGE_RATE_FEED === "off" ? null : createBnmRates();
}

/** Our bank's rates (ADR-110), or null without a key or when rates are off: accounting types them. */
export function bankRateFeedFromEnv(env: ServerEnv): BankRateFeed | null {
  const apiKey = env.ALLRATESTODAY_API_KEY;
  return apiKey && env.EXCHANGE_RATE_FEED !== "off" ? createBankRates({ apiKey }) : null;
}

/** Which mail providers this environment reaches (ADR-065, ADR-112), and whether they are real. */
export function mailSetupOf(env: Pick<ServerEnv, "MAIL_GATEWAY">): {
  mode: "off" | "live" | "fake";
  providers: MailProvider[];
} {
  if (env.MAIL_GATEWAY === "off") return { mode: "off", providers: [] };
  if (env.MAIL_GATEWAY === "fake") return { mode: "fake", providers: [...MAIL_PROVIDERS] };
  const named = env.MAIL_GATEWAY.split(",");
  return { mode: "live", providers: MAIL_PROVIDERS.filter((p) => named.includes(p)) };
}

/** What the app's screens offer (no adapter is built in a request). */
export const mailSetup = () => mailSetupOf(serverEnv());

function gmailFromEnv(env: ServerEnv): MailboxGateway | null {
  const { mode, providers } = mailSetupOf(env);
  if (!providers.includes("gmail")) return null;
  if (mode === "fake") return createFakeGmail();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) return null;
  return createGmailGateway({
    clientId: env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
  });
}

/**
 * The worker's mail adapters, or null when mail is off. The fakes keep their
 * mailboxes for the life of the process (local demos, e2e); the real ones talk
 * only to the providers' fixed hosts.
 */
export function mailServersFromEnv(
  env: ServerEnv,
): { gateway: MailboxGateway | null; imap: ImapGateway | null } | null {
  const { mode, providers } = mailSetupOf(env);
  if (mode === "off") return null;
  const zoho = () => (mode === "fake" ? createFakeZoho() : createZohoGateway());
  return { gateway: gmailFromEnv(env), imap: providers.includes("zoho") ? zoho() : null };
}

/** Register client addresses for mail matching (ADR-065): mail may not read register tables. */
export const clientAddressBook: ClientAddressBook = {
  match: (db, ctx, addresses, publicDomains) =>
    matchClientsByAddress(db, ctx, { addresses, publicDomains }),
};

/** The signed-in user's own address for personal mailboxes (ADR-065). */
export const staffDirectory: ConnectDeps["staff"] = { ownEmail: getOwnEmail };

/** Names and phones for mail signatures and the From line (ADR-065). */
export const staffContacts: StaffContacts = { own: getOwnContact, all: listMailContacts };

/**
 * What a request needs to connect a mailbox: the sealing box, the consent-URL
 * builder (pure, no network) and the public origin for Google's redirect.
 */
export function appMailConnectDeps(): ConnectDeps {
  const env = serverEnv();
  return {
    box: appSecretBox(),
    gateway: gmailFromEnv(env),
    zoho: mailSetupOf(env).providers.includes("zoho"),
    appUrl: env.APP_URL ?? "http://localhost:3000",
    staff: staffDirectory,
  };
}

/** The Telegram Bot API (ADR-063), or undefined when TELEGRAM_BOT_TOKEN is unset (the bot is off). */
/** Our own bot-api server serves files up to the ADR-018 limits; the cloud API up to 20 MB. */
export function telegramDownloadLimit(env: ServerEnv): number {
  return env.TELEGRAM_API_ROOT && env.TELEGRAM_FILE_ROOT ? 200 * 1024 * 1024 : CLOUD_FILE_LIMIT;
}

export function telegramFromEnv(env: ServerEnv): TelegramGateway | undefined {
  if (!env.TELEGRAM_BOT_TOKEN) return undefined;
  return createBotApiGateway({
    token: env.TELEGRAM_BOT_TOKEN,
    ...(env.TELEGRAM_API_ROOT ? { apiRoot: env.TELEGRAM_API_ROOT } : {}),
    ...(env.TELEGRAM_FILE_ROOT ? { fileRoot: env.TELEGRAM_FILE_ROOT } : {}),
  });
}

/** ElevenLabs Scribe for voice notes (M5 phase 6), or undefined without ELEVENLABS_API_KEY. */
export function transcriberFromEnv(env: ServerEnv): Transcriber | undefined {
  if (!env.ELEVENLABS_API_KEY) return undefined;
  return createScribeTranscriber({
    apiKey: env.ELEVENLABS_API_KEY,
    model: env.ELEVENLABS_STT_MODEL,
    baseUrl: env.ELEVENLABS_BASE_URL,
  });
}

/** Claude for sorting field reports (M5 phase 6), or undefined without ANTHROPIC_API_KEY. */
export function structurerFromEnv(env: ServerEnv): FieldReportStructurer | undefined {
  if (!env.ANTHROPIC_API_KEY) return undefined;
  return createClaudeStructurer({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL });
}

/** A spoken question is short and someone waits for it (ADR-105 step 3). */
const QUESTION_TIMEOUT_MS = 30_000;

/** Speech to text for the assistant's spoken questions, or undefined without ELEVENLABS_API_KEY. */
export function questionTranscriberFromEnv(env: ServerEnv): QuestionTranscriber | undefined {
  if (!env.ELEVENLABS_API_KEY) return undefined;
  return createScribeTranscriber({
    apiKey: env.ELEVENLABS_API_KEY,
    model: env.ELEVENLABS_STT_MODEL,
    baseUrl: env.ELEVENLABS_BASE_URL,
    timeoutMs: QUESTION_TIMEOUT_MS,
  });
}

/** The assistant's voice (ADR-105 step 4), or undefined without ELEVENLABS_API_KEY. */
export function speakerFromEnv(env: ServerEnv): Speaker | undefined {
  if (!env.ELEVENLABS_API_KEY) return undefined;
  return createElevenLabsSpeaker({
    apiKey: env.ELEVENLABS_API_KEY,
    voiceId: env.ELEVENLABS_VOICE_ID,
    model: env.ELEVENLABS_TTS_MODEL,
    baseUrl: env.ELEVENLABS_BASE_URL,
  });
}

/** Claude for the CRM assistant (ADR-105), or undefined without ANTHROPIC_API_KEY. */
export function assistantModelFromEnv(env: ServerEnv): AssistantModel | undefined {
  if (!env.ANTHROPIC_API_KEY) return undefined;
  return createClaudeAssistant({
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.ANTHROPIC_ASSISTANT_MODEL,
    baseUrl: env.ANTHROPIC_BASE_URL,
  });
}

/** Claude for the voice secretary (ADR-123), or undefined without ANTHROPIC_API_KEY. */
export function talkModelFromEnv(env: ServerEnv): TalkModel | undefined {
  if (!env.ANTHROPIC_API_KEY) return undefined;
  return createClaudeTalker({ apiKey: env.ANTHROPIC_API_KEY, baseUrl: env.ANTHROPIC_BASE_URL });
}

/** The secretary's ears and voice (ADR-123), or undefined without ELEVENLABS_API_KEY. */
export function voiceProviderFromEnv(env: ServerEnv): VoiceProvider | undefined {
  if (!env.ELEVENLABS_API_KEY) return undefined;
  return createElevenLabsVoice({
    apiKey: env.ELEVENLABS_API_KEY,
    voiceId: env.ELEVENLABS_VOICE_ID,
    model: env.ELEVENLABS_TTS_MODEL,
    baseUrl: env.ELEVENLABS_BASE_URL,
  });
}
/** Checks that a connection to the voice service comes from the provider. */
export {
  AUTH_SCHEME as VOICE_AUTH_SCHEME,
  claimedEngine,
  SIGNATURE_HEADER as VOICE_SIGNATURE_HEADER,
  verifyUpstream,
} from "@/integrations/elevenlabs/upstream-auth";

/** Claude for searching the web for a part (ADR-108), or undefined without ANTHROPIC_API_KEY. */
export function partSearchModelsFromEnv(env: ServerEnv): PartSearchModels | undefined {
  if (!env.ANTHROPIC_API_KEY) return undefined;
  const options = {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.ANTHROPIC_ASSISTANT_MODEL,
    baseUrl: env.ANTHROPIC_BASE_URL,
  };
  // Both together stay under the job's 230 s; a long list takes the sorter over a minute.
  return {
    finder: createClaudeWebSearch({ ...options, timeoutMs: 130_000 }),
    sorter: createClaudeAssistant({ ...options, timeoutMs: 90_000 }),
  };
}

/**
 * The worker's push gateway (ADR-119), or undefined without all three
 * VAPID_* and APP_URL: then no push is offered or sent.
 */
export function pushGatewayFromEnv(env: ServerEnv): PushGateway | undefined {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT || !env.APP_URL) return undefined;
  return createWebPushGateway({
    publicKey: VAPID_PUBLIC_KEY,
    privateKey: VAPID_PRIVATE_KEY,
    subject: VAPID_SUBJECT,
  });
}

/**
 * The public key the environment should have, when its private key comes with
 * another one or none (ADR-119): the worker says so at start. Null: all is well.
 */
export function expectedPushPublicKey(env: ServerEnv): string | null {
  if (!env.VAPID_PRIVATE_KEY) return null;
  const expected = vapidPublicKeyOf(env.VAPID_PRIVATE_KEY);
  return expected === env.VAPID_PUBLIC_KEY ? null : expected;
}

/** The public key a browser needs to turn pushes on, or null when pushes are off. */
export const pushPublicKey = (): string | null => serverEnv().VAPID_PUBLIC_KEY ?? null;

/** SMS codes (Phase 5, ADR-069): sms.md, built per send from the account saved under Admin, SMS. */
export const smsGateway: SmsGatewayFactory = (credentials) => createSmsMdSender(credentials);
