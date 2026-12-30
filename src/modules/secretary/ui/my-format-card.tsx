"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, Card } from "@/ui";

import { saveMyFormatSchema } from "../schemas";
import type { PersonSettings } from "../service/settings";
import { FormatForm, useFormatSummary } from "./format-form";

/** My Profile: how the voice secretary speaks with me (ADR-123). Her voice is the Global Admin's. */
export function MyFormatCard({
  format,
  save,
}: {
  format: PersonSettings | null;
  save: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("secretary.mine");
  const summary = useFormatSummary(format);
  const [open, setOpen] = useState(false);
  return (
    <Card title={t("title")} description={t("description")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-body text-text">{summary}</span>
        <Button
          data-guide="secretary.myFormat"
          variant="secondary"
          iconLeft={<Pencil />}
          onClick={() => setOpen(true)}
        >
          {t("change")}
        </Button>
      </div>
      {open ? (
        <FormatForm
          title={t("title")}
          intro={t("intro")}
          format={format}
          schema={saveMyFormatSchema}
          action={save}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </Card>
  );
}
