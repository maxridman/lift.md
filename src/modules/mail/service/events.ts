/** Mail events and the worker queues that take them (docs/ARCHITECTURE.md section 3.6). */
export const MAILBOX_AUTHORIZED = "mail.mailbox.authorized.v1";
export const MAILBOX_CONNECTED = "mail.mailbox.connected.v1";
export const MAILBOX_DISCONNECTED = "mail.mailbox.disconnected.v1";

/** `mail.connect`: exchanges the stored OAuth code with Google (ADR-065). */
export const CONNECT_SUBSCRIBER = "mail.connect";
/** `mail.revoke`: revokes a disconnected mailbox's token and deletes it. */
export const REVOKE_SUBSCRIBER = "mail.revoke";
