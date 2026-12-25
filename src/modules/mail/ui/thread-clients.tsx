"use client";

import { Building2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Badge, IconButton, SchemaFormDrawer } from "@/ui";

import type { ThreadDetail } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

export interface ClientActions {
  link: MailAction;
  unlink: MailAction;
  search: (values: unknown) => Promise<ActionResult<{ id: string; name: string }[]>>;
}

const linkSchema = z.object({ clientId: z.uuid().nullable(), client: z.looseObject({}) });

/**
 * The clients of a conversation: matched by address or domain, or linked by
 * hand. With `actions` a client can be added, and one that is not an exact
 * address match removed.
 */
export function ThreadClients({
  threadId,
  clients,
  showLinks,
  actions,
}: {
  threadId: string;
  clients: ThreadDetail["clients"];
  /** Link the names to the client's page (with `register.read`). */
  showLinks: boolean;
  actions: ClientActions | null;
}) {
  const t = useTranslations("mail.thread");
  const { busy, run } = useMailAction();
  const [linking, setLinking] = useState(false);
  if (clients.length === 0 && !actions) return null;

  return (
    <span role="group" className="flex flex-wrap items-center gap-1" aria-label={t("clients")}>
      {clients.map((c) => {
        const label = c.match === "domain" ? t("domainMatch", { name: c.name }) : c.name;
        const badge = <Badge tone={c.match === "domain" ? "warning" : "info"}>{label}</Badge>;
        return (
          <span key={c.id} className="flex items-center">
            {showLinks ? <Link href={`/register/clients/${c.id}`}>{badge}</Link> : badge}
            {actions && c.match !== "exact" ? (
              <IconButton
                size="sm"
                label={t("unlinkClient", { name: c.name })}
                disabled={busy}
                onClick={() => void run(actions.unlink, { threadId, clientId: c.id })}
              >
                <X />
              </IconButton>
            ) : null}
          </span>
        );
      })}
      {actions ? (
        <IconButton size="sm" label={t("linkClient")} onClick={() => setLinking(true)}>
          <Building2 />
        </IconButton>
      ) : null}
      {actions && linking ? (
        <SchemaFormDrawer
          open
          onOpenChange={setLinking}
          formId="mail-link-client"
          title={t("linkClient")}
          schema={linkSchema}
          defaults={{ clientId: null, client: null }}
          fields={[
            {
              name: "client",
              label: t("client"),
              kind: "lookup",
              required: true,
              lookup: {
                placeholder: t("clientSearch"),
                clear: { clientId: null },
                load: async (q) => {
                  const r = await actions.search({ q });
                  if (!r.ok) throw new Error(r.problem.code);
                  return r.data.map((c) => ({
                    key: c.id,
                    label: c.name,
                    values: { clientId: c.id },
                  }));
                },
              },
            },
          ]}
          action={(values) =>
            actions.link({
              threadId,
              clientId: (values as { clientId: string }).clientId,
            }) as Promise<ActionResult<unknown>>
          }
          success={t("clientLinked")}
        />
      ) : null}
    </span>
  );
}
