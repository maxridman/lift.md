"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, FoldCard, Select, type SelectOption, Switch, useActionRunner } from "@/ui";

import type { NoticeCategory } from "../db/schema";
import type { BurstLimit, NoticeSettings } from "../service/settings";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => i * 30);
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * "Notifications" on the profile (ADR-097, Max 2026-12-19): for each kind
 * of notice the person can receive, the CRM bell, Telegram and push (ADR-119);
 * their devices; quiet hours and a burst limit for Telegram and push. Their own preference (no audit row).
 */
export function NoticeSettingsCard({
  settings,
  telegramLinked,
  devices,
  save,
}: {
  settings: NoticeSettings;
  telegramLinked: boolean;
  /** "My Devices"; absent when the server has no push keys, then there is no Push column either. */
  devices?: ReactNode;
  save: Action;
}) {
  const t = useTranslations("noticeSettings");
  const run = useActionRunner();
  const [value, setValue] = useState(settings);
  const [saved, setSaved] = useState(settings);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(value) !== JSON.stringify(saved);

  const times = useMemo<SelectOption<string>[]>(
    () => HALF_HOURS.map((m) => ({ value: String(m), label: hhmm(m) })),
    [],
  );
  const limits: SelectOption<string>[] = [
    { value: "3", label: t("burst.limit", { count: 3 }) },
    { value: "5", label: t("burst.limit", { count: 5 }) },
    { value: "10", label: t("burst.limit", { count: 10 }) },
    { value: "none", label: t("burst.none") },
  ];
  const modes: SelectOption[] = [
    { value: "silent", label: t("quiet.silent") },
    { value: "hold", label: t("quiet.hold") },
  ];

  function setCategory(category: NoticeCategory, field: "bell" | "telegram" | "push", on: boolean) {
    setValue((v) => ({
      ...v,
      categories: v.categories.map((c) => (c.category === category ? { ...c, [field]: on } : c)),
    }));
  }

  async function onSave() {
    setBusy(true);
    try {
      await run(() => save(value), t("saved"));
      setSaved(value);
    } catch {
      // The runner already showed the problem.
    } finally {
      setBusy(false);
    }
  }

  const sameTimes = value.quietFrom === value.quietTo;
  return (
    // Folded until opened, so Profile stays short on a phone (Max 2026-12-19).
    <FoldCard title={t("title")} guideId="notices.open">
      <div className="flex flex-col gap-section">
        <p className="text-body text-text-muted">{t("description")}</p>
        {value.categories.length === 0 ? (
          <p className="text-body text-text-muted">{t("empty")}</p>
        ) : (
          <table data-guide="notices.kinds" className="w-full text-body">
            <caption className="sr-only">{t("title")}</caption>
            <thead>
              <tr className="text-left text-secondary text-text-muted">
                <th scope="col" className="pb-2 font-normal">
                  {t("kind")}
                </th>
                <th scope="col" className="w-16 pb-2 text-center font-normal sm:w-24">
                  {t("bell")}
                </th>
                <th scope="col" className="w-16 pb-2 text-center font-normal sm:w-24">
                  {t("telegram")}
                </th>
                {devices ? (
                  <th scope="col" className="w-16 pb-2 text-center font-normal sm:w-24">
                    {t("push")}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {value.categories.map((c) => (
                <tr key={c.category} className="border-t border-border">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span className="block text-text">{t(`kinds.${c.category}.label`)}</span>
                    <span className="block text-secondary text-text-muted">
                      {t(`kinds.${c.category}.hint`)}
                    </span>
                  </th>
                  <td className="py-2 text-center">
                    <Switch
                      checked={c.bell}
                      onCheckedChange={(on) => setCategory(c.category, "bell", on)}
                      aria-label={t("bellFor", { kind: t(`kinds.${c.category}.label`) })}
                      disabled={busy}
                    />
                  </td>
                  <td className="py-2 text-center">
                    <Switch
                      checked={c.telegram}
                      onCheckedChange={(on) => setCategory(c.category, "telegram", on)}
                      aria-label={t("telegramFor", { kind: t(`kinds.${c.category}.label`) })}
                      disabled={busy}
                    />
                  </td>
                  {devices ? (
                    <td className="py-2 text-center">
                      <Switch
                        checked={c.push}
                        onCheckedChange={(on) => setCategory(c.category, "push", on)}
                        aria-label={t("pushFor", { kind: t(`kinds.${c.category}.label`) })}
                        disabled={busy}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {telegramLinked ? null : <p className="text-secondary text-text-muted">{t("notLinked")}</p>}
        {devices}

        <div className="flex flex-col gap-field">
          <Switch
            checked={value.quietEnabled}
            onCheckedChange={(on) => setValue((v) => ({ ...v, quietEnabled: on }))}
            label={t("quiet.label")}
            description={t("quiet.hint")}
            disabled={busy}
          />
          {value.quietEnabled ? (
            <div className="flex flex-wrap items-center gap-3 pl-12">
              <label className="flex items-center gap-2 text-body">
                <span>{t("quiet.from")}</span>
                <Select
                  options={times}
                  value={String(value.quietFrom)}
                  onChange={(m) => m && setValue((v) => ({ ...v, quietFrom: Number(m) }))}
                  aria-label={t("quiet.from")}
                  size="sm"
                  disabled={busy}
                />
              </label>
              <label className="flex items-center gap-2 text-body">
                <span>{t("quiet.to")}</span>
                <Select
                  options={times}
                  value={String(value.quietTo)}
                  onChange={(m) => m && setValue((v) => ({ ...v, quietTo: Number(m) }))}
                  aria-label={t("quiet.to")}
                  size="sm"
                  invalid={sameTimes}
                  disabled={busy}
                />
              </label>
              {sameTimes ? (
                <p className="text-secondary text-danger" role="alert">
                  {t("quiet.same")}
                </p>
              ) : null}
              <label className="flex basis-full flex-col gap-1 text-body sm:max-w-80">
                <span>{t("quiet.mode")}</span>
                <Select
                  options={modes}
                  value={value.quietMode}
                  onChange={(m) =>
                    m && setValue((v) => ({ ...v, quietMode: m === "hold" ? "hold" : "silent" }))
                  }
                  aria-label={t("quiet.mode")}
                  disabled={busy}
                />
              </label>
            </div>
          ) : null}
        </div>

        <label className="flex flex-col gap-1 text-body sm:max-w-80">
          <span>{t("burst.label")}</span>
          <Select
            options={limits}
            value={value.burstLimit === null ? "none" : String(value.burstLimit)}
            onChange={(v) =>
              v &&
              setValue((s) => ({
                ...s,
                burstLimit: (v === "none" ? null : Number(v)) as BurstLimit,
              }))
            }
            aria-label={t("burst.label")}
            disabled={busy}
          />
          <span className="text-secondary text-text-muted">{t("burst.hint")}</span>
        </label>

        <div>
          <Button
            data-guide="notices.save"
            onClick={() => void onSave()}
            disabled={busy || !changed || sameTimes}
          >
            {t("save")}
          </Button>
        </div>
      </div>
    </FoldCard>
  );
}
