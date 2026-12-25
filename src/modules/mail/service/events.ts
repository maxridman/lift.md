/** Mail events and the worker queues that take them (docs/ARCHITECTURE.md section 3.6). */
export const MAILBOX_AUTHORIZED = "mail.mailbox.authorized.v1";
export const MAILBOX_CONNECTED = "mail.mailbox.connected.v1";
export const MAILBOX_DISCONNECTED = "mail.mailbox.disconnected.v1";

/** `mail.connect`: exchanges the stored OAuth code with Google (ADR-065). */
export const CONNECT_SUBSCRIBER = "mail.connect";
/** `mail.revoke`: revokes a disconnected mailbox's token and deletes it. */
export const REVOKE_SUBSCRIBER = "mail.revoke";

/** A user changed a thread's Gmail labels here (read, archive, trash); payload `{mailboxId, gmailIds, add, remove}`. */
export const THREAD_MODIFIED = "mail.thread.modified.v1";
/** `mail.modify`: applies the same label change in Gmail. */
export const MODIFY_SUBSCRIBER = "mail.modify";

/** Someone opened attachments still in Gmail; payload `{messageId, attachmentIds}`. */
export const ATTACHMENTS_REQUESTED = "mail.attachments.requested.v1";
/** `mail.fetch-attachments`: copies them from Gmail into the file storage. */
export const FETCH_SUBSCRIBER = "mail.fetch-attachments";

/** A message written here is ready to go; payload `{outgoingId}`. */
export const OUTGOING_REQUESTED = "mail.outgoing.requested.v1";
/** `mail.send`: sends it through Gmail, once. */
export const SEND_SUBSCRIBER = "mail.send";
