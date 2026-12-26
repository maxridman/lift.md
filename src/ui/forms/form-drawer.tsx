"use client";
/*
 * A Drawer that holds one form (docs/UI-COMPONENTS.md section 4.3): Cancel and
 * a submit button in the footer, the unsaved-changes guard, and a confirm on
 * close while the form is dirty. The form inside sets `id={formId}`.
 */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "../primitives/button";
import { Drawer } from "../primitives/dialog";
import { UnsavedChangesGuard } from "./unsaved-changes-guard";

export function FormDrawer({
  open,
  onOpenChange,
  title,
  description,
  formId,
  submitLabel,
  submitting,
  dirty,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  formId: string;
  submitLabel?: ReactNode;
  submitting: boolean;
  dirty: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("ui");
  const mayClose = () => !dirty || window.confirm(t("unsavedChanges"));
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      onBeforeClose={mayClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={() => mayClose() && onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={formId} loading={submitting} data-guide={`${formId}.submit`}>
            {submitLabel ?? t("save")}
          </Button>
        </>
      }
    >
      <UnsavedChangesGuard when={open && dirty} />
      {children}
    </Drawer>
  );
}
