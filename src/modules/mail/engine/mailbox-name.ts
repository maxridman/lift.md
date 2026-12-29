/** How a mailbox is called in lists: a shared one by its name, any other by its address. */
export function mailboxName(mailbox: { address: string; displayName: string | null }): string {
  return mailbox.displayName ?? mailbox.address;
}

/** A sender as "Office <office@lift.md>", or the bare address when it has no other name. */
export function senderText(sender: { address: string; label: string }): string {
  return sender.label === sender.address ? sender.address : `${sender.label} <${sender.address}>`;
}
