"use client";

import {
  BatteryCharging,
  ClipboardCheck,
  FileText,
  Hammer,
  LifeBuoy,
  type LucideIcon,
  Package,
  PauseCircle,
  PhoneOff,
  Siren,
  StickyNote,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DateText,
  EmptyState,
  MediaGallery,
  StatusBadge,
  Timeline,
  type TimelineItem,
  useProblem,
} from "@/ui";

import type { HistoryItem } from "../service/log";

export interface ServicingHistoryPage {
  items: HistoryItem[];
  nextCursor: string | null;
}

const LOG_ICONS: Record<string, LucideIcon> = {
  document: FileText,
  emergency_call: Siren,
  false_call: PhoneOff,
  inspection: ClipboardCheck,
  maintenance_visit: Wrench,
  note: StickyNote,
  repair: Hammer,
  rescue: LifeBuoy,
  ups_discharge: BatteryCharging,
};

/**
 * One elevator's servicing history (visits with their files, stops, parts),
 * newest first, 20 at a time. Used on the phone page and the desktop
 * elevator page; the page checks `servicing.read`.
 */
export function ServicingHistory({
  elevatorId,
  initial,
  load,
}: {
  elevatorId: string;
  initial: ServicingHistoryPage;
  load: (input: {
    elevatorId: string;
    cursor: string;
  }) => Promise<ActionResult<ServicingHistoryPage>>;
}) {
  const t = useTranslations("servicing");
  const report = useProblem();
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  // A refresh after a new record brings a new first page: start from it again,
  // but only when the first page really changed (a refresh alone keeps "show more").
  const signature = `${initial.items[0]?.id ?? ""}|${initial.items.length}|${initial.nextCursor ?? ""}`;
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setPage(initial);
  }
  // "Show more" answers for an older first page are dropped.
  const current = useRef(signature);
  useEffect(() => {
    current.current = signature;
  }, [signature]);

  const more = async () => {
    if (!page.nextCursor || busy) return;
    const started = signature;
    setBusy(true);
    try {
      const result = await load({ elevatorId, cursor: page.nextCursor });
      if (started !== current.current) return;
      if (result.ok) {
        setPage((p) => {
          const known = new Set(p.items.map((i) => i.id));
          return {
            items: [...p.items, ...result.data.items.filter((i) => !known.has(i.id))],
            nextCursor: result.data.nextCursor,
          };
        });
      } else {
        report(result.problem);
      }
    } finally {
      setBusy(false);
    }
  };

  const toItem = (item: HistoryItem): TimelineItem => {
    if (item.kind === "idle") {
      return {
        id: item.id,
        at: <DateText value={item.at} />,
        icon: <PauseCircle />,
        tone: item.status === "rejected" ? "neutral" : "warning",
        kind: item.status ? (
          <StatusBadge domain="idlePeriod" status={item.status as never} />
        ) : null,
        summary: (
          <span className="flex flex-col gap-0.5">
            <span>{t("history.stopped", { reason: label("idleReasons", item.title) })}</span>
            <span className="text-secondary text-text-muted">
              {item.until ? (
                <>
                  {t("history.until")} <DateText value={item.until} />
                </>
              ) : (
                <span className="text-warning">{t("history.ongoing")}</span>
              )}
            </span>
            {item.body ? <span className="text-secondary text-text-muted">{item.body}</span> : null}
          </span>
        ),
      };
    }
    if (item.kind === "part") {
      return {
        id: item.id,
        at: <DateText value={item.at} />,
        icon: <Package />,
        kind: item.status ? <StatusBadge domain="sparePart" status={item.status as never} /> : null,
        summary: (
          <span className="flex flex-col gap-0.5">
            <span>{t("history.part", { name: item.title })}</span>
            {item.body ? (
              <span className="text-secondary text-text-muted numeric">{item.body}</span>
            ) : null}
          </span>
        ),
      };
    }
    const Icon = LOG_ICONS[item.title] ?? Wrench;
    return {
      id: item.id,
      at: <DateText value={item.at} format="datetime" />,
      icon: <Icon />,
      tone: item.title === "emergency_call" || item.title === "rescue" ? "danger" : "primary",
      kind: label("logKinds", item.title),
      summary: (
        <span className="flex flex-col gap-2">
          {item.body ? <span className="whitespace-pre-line">{item.body}</span> : null}
          {item.files.length > 0 ? <MediaGallery files={item.files} /> : null}
        </span>
      ),
    };
  };

  function label(group: "idleReasons" | "logKinds", code: string) {
    const key = `${group}.${code}`;
    return t.has(key) ? t(key as never) : code;
  }

  return (
    <Card title={t("history.title")} data-testid="servicing-history">
      {page.items.length === 0 ? (
        <EmptyState title={t("history.empty")} description={t("history.emptyHint")} />
      ) : (
        <Timeline
          items={page.items.map(toItem)}
          footer={
            page.nextCursor ? (
              <Button variant="secondary" size="sm" onClick={more} loading={busy}>
                {t("history.more")}
              </Button>
            ) : null
          }
        />
      )}
    </Card>
  );
}
