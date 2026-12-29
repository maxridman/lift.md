"use client";
import { MailInboxScreen } from "@/modules/mail/ui/inbox-screen";
import { MailThreadScreen } from "@/modules/mail/ui/thread-screen";
import type { ComposeSender, ThreadItem } from "@/modules/mail/ui/types";

/** Mail screens with sample data (dev only, ADR-030). */
const done = async () => ({ ok: true as const, data: null });
const SENDER: ComposeSender = {
  mailboxId: "m1",
  address: "admin@lift.md",
  label: "admin@lift.md",
  signatureHtml: "<p>Admin<br>lift.md<br>+373 22 000 000</p>",
};
// Whole hours, so the server and the browser render the same times.
const hoursAgo = (h: number) =>
  new Date((Math.floor(Date.now() / 3_600_000) - h) * 3_600_000).toISOString();

const sample: [string, string, string, number, boolean, string[]][] = [
  [
    "Ion Rusu",
    "Lift oprit, bloc 3",
    "Bună ziua, liftul din scara 2 s-a oprit azi dimineață.",
    1,
    true,
    ["Dacia 23"],
  ],
  [
    "Elena Popa",
    "Factura noiembrie",
    "Vă rugăm să trimiteți factura pentru noiembrie cu actul.",
    3,
    true,
    [],
  ],
  [
    "Moldcell Business",
    "Contract nr. 45/2026",
    "Atașat găsiți contractul semnat.",
    26,
    false,
    ["Moldcell"],
  ],
  [
    "Sergiu Ceban",
    "Re: Oferta lift pasageri",
    "Mulțumim pentru ofertă, revenim până vineri.",
    50,
    false,
    [],
  ],
  [
    "Ana Lungu",
    "Revizia lunară",
    "Confirmăm vizita tehnicianului pe 15 decembrie.",
    80,
    false,
    ["Dacia 23"],
  ],
  ["Victor Rotari", "Piese de schimb", "Butoanele de apel au sosit la depozit.", 200, false, []],
  [
    "Primăria Botanica",
    "Solicitare informație",
    "Rugăm informație despre ascensoarele din sector.",
    400,
    false,
    [],
  ],
];

export const PREVIEW_THREADS: ThreadItem[] = sample.map(
  ([name, subject, snippet, h, unread, clients], i) => ({
    id: `0194f1c2-0000-7000-8000-00000000000${i}`,
    subject,
    lastMessageAt: hoursAgo(h),
    status: null,
    assignee: null,
    unread: unread ? 1 : 0,
    messages: i === 3 ? 3 : 1,
    snippet,
    fromName: name,
    fromAddress: `${name.split(" ")[0]!.toLowerCase()}@client.md`,
    clients: clients.map((c, j) => ({ id: `c${j}`, name: c })),
    domainOnly: i === 4,
    hasAttachments: i === 2 || i === 1,
  }),
);

export function MailPreviewScreen() {
  return (
    <MailInboxScreen
      mailboxes={[
        {
          id: "m1",
          kind: "personal",
          address: "admin@lift.md",
          displayName: null,
          status: "active",
          unread: 2,
          open: 2,
          canWork: true,
        },
        {
          id: "m2",
          kind: "shared",
          address: "info@lift.md",
          displayName: "info",
          status: "active",
          unread: 5,
          open: 5,
          canWork: true,
        },
        {
          id: "m3",
          kind: "shared",
          address: "service@lift.md",
          displayName: "Service",
          status: "active",
          unread: 0,
          open: 0,
          canWork: true,
        },
      ]}
      mailboxId="m1"
      folder="inbox"
      q=""
      threads={PREVIEW_THREADS}
      nextCursor="1764576000000_0194f1c2-0000-7000-8000-0000000000b1"
      outgoing={[
        {
          id: "o1",
          to: ["ion@client.md"],
          subject: "Re: Revizia lunară",
          snippet: "Confirmăm vizita pe 15 decembrie.",
          files: 0,
          status: "failed",
          errorCode: "unavailable",
          refused: [],
          requestedAt: hoursAgo(1),
        },
      ]}
      retry={done}
      discard={done}
    />
  );
}

export function MailThreadPreviewScreen() {
  return (
    <MailThreadScreen
      thread={{
        id: "0194f1c2-0000-7000-8000-0000000000c1",
        subject: "Lift oprit, bloc 3",
        mailbox: {
          id: "m3",
          kind: "shared",
          label: "Service",
          address: "service@lift.md",
          active: true,
        },
        clients: [{ id: "c1", name: "Dacia 23", match: "exact" }],
        canWork: true,
        queue: {
          status: "assigned",
          version: 1,
          assignee: { value: "u1", label: "Serghei Volkov" },
          members: [
            { value: "u2", label: "Elena Moraru" },
            { value: "u1", label: "Serghei Volkov" },
          ],
        },
        links: [
          {
            type: "idle_period",
            id: "l1",
            label: null,
            href: "/servicing/idle-periods",
          },
        ],
        messages: [
          {
            id: "x1",
            direction: "in",
            fromName: "Ion Rusu",
            sentAt: hoursAgo(5),
            bodyText:
              "Bună ziua,\n\nLiftul din scara 2 s-a oprit azi dimineață între etajele 4 și 5.\n\nCu respect,\nIon Rusu",
            bodyHtml: null,
            unread: false,
            trashed: false,
            inInbox: true,
            participants: [
              { role: "from" as const, address: "ion@client.md", name: "Ion Rusu" },
              { role: "to", address: "admin@lift.md", name: null },
            ],
            attachments: [
              {
                id: "a1",
                filename: "foto-lift.jpg",
                mimeType: "image/jpeg",
                sizeBytes: 482_000,
                inline: false,
                contentId: null,
                state: "remote",
              },
            ],
          },
          {
            id: "x2",
            direction: "out",
            fromName: "Admin",
            sentAt: hoursAgo(1),
            bodyText: "Bună ziua,\n\nTehnicianul ajunge în 40 de minute.\n\nlift.md",
            bodyHtml: null,
            unread: false,
            trashed: false,
            inInbox: true,
            participants: [
              { role: "from", address: "admin@lift.md", name: "Admin" },
              { role: "to", address: "ion@client.md", name: "Ion Rusu" },
            ],
            attachments: [],
          },
        ],
      }}
      change={done}
      attachments={{
        request: async () => ({ ok: true, data: { a1: "blocked" } }),
        statuses: async () => ({ ok: true, data: { a1: "blocked" } }),
        save: done,
      }}
      saveTargets={[{ folderId: null, name: "My Files" }]}
      sender={SENDER}
      canAttach
      send={async () => ({ ok: true, data: { id: "o2" } })}
      outgoing={[]}
      retry={done}
      discard={done}
      showClientLinks={false}
      queueActions={{ assign: done, close: done }}
      clientActions={{
        link: done,
        unlink: done,
        search: async () => ({ ok: true, data: [{ id: "c1", name: "Dacia 23" }] }),
      }}
    />
  );
}
