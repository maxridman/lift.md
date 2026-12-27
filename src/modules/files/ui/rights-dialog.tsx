"use client";

import { UserMinus, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Dialog, IconButton, SearchableSelect, Select } from "@/ui";

import { type Level, LEVELS } from "../engine/access";

/** Who may do what in a shared top folder and everything in it (ADR-070, ADR-111). */
export function RightsDialog({
  rights,
  staff,
  busy,
  onClose,
  set,
  remove,
}: {
  rights: { userId: string; level: Level }[];
  staff: { id: string; name: string }[];
  busy: boolean;
  onClose(): void;
  set(userId: string, level: Level): Promise<boolean>;
  remove(userId: string): Promise<boolean>;
}) {
  const t = useTranslations("files");
  const [person, setPerson] = useState<string | null>(null);
  const [level, setLevel] = useState<Level>("read");
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const levels = LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) }));
  const candidates = staff
    .filter((s) => !rights.some((r) => r.userId === s.id))
    .map((s) => ({ value: s.id, label: s.name }));

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("share")}
      description={t("shareHint")}
    >
      <div className="flex flex-col gap-4">
        <ul aria-label={t("people")} className="flex flex-col divide-y divide-border">
          {rights.map((r) => (
            <li key={r.userId} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate">
                {nameOf.get(r.userId) ?? t("formerUser")}
              </span>
              <Select
                aria-label={t("levelFor", { name: nameOf.get(r.userId) ?? t("formerUser") })}
                options={levels}
                value={r.level}
                disabled={busy}
                onChange={(v) => v && v !== r.level && void set(r.userId, v)}
                className="w-36"
              />
              <IconButton
                label={t("removePerson")}
                variant="ghost"
                disabled={busy}
                onClick={() => void remove(r.userId)}
              >
                <UserMinus />
              </IconButton>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <SearchableSelect
              aria-label={t("addPerson")}
              options={candidates}
              value={person}
              onChange={setPerson}
              placeholder={t("pickPerson")}
              disabled={busy || candidates.length === 0}
            />
          </div>
          <Select
            aria-label={t("levelNew")}
            options={levels}
            value={level}
            onChange={(v) => v && setLevel(v)}
            className="w-36"
          />
          <Button
            data-guide="files.person-add"
            variant="secondary"
            iconLeft={<UserPlus />}
            disabled={busy || !person}
            onClick={() => person && void set(person, level).then((ok) => ok && setPerson(null))}
          >
            {t("addPerson")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
