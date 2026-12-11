"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Button,
  Drawer,
  Form,
  FormField,
  Input,
  MoneyInput,
  Select,
  UnsavedChangesGuard,
  usePermissions,
  useToast,
  zodErrorMap,
} from "@/ui";
import type { PreviewElevator } from "../fixtures";
import { previewMarker } from "../marker";

export { previewMarker };

const schema = z.object({
  manufacturer: z.string().min(1),
  model: z.string().min(1).max(60),
  capacityKg: z.coerce.number<string>().int().min(100).max(5000),
  stops: z.coerce.number<string>().int().min(2).max(60),
  technician: z.string().min(1),
  monthlyFeeBani: z.bigint().nullable(),
});
type Values = z.input<typeof schema>;

const TECHNICIANS = [
  "Pavel Grosu",
  "Nicolae Ciobanu",
  "Алексей Морозов",
  "Ruslan Cojocaru",
  "Vitalie Lupu",
];

/** EditDrawer pattern: Drawer + Form + UnsavedChangesGuard. */
export function EditElevatorDrawer({
  open,
  onOpenChange,
  elevator,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  elevator: PreviewElevator;
}) {
  const t = useTranslations("preview.elevator");
  const tu = useTranslations("ui");
  const toast = useToast();
  const permissions = usePermissions();
  const defaults: Values = {
    manufacturer: elevator.manufacturer,
    model: elevator.model,
    capacityKg: String(elevator.capacityKg),
    stops: String(elevator.stops),
    technician: elevator.technician,
    monthlyFeeBani: BigInt(elevator.monthlyFeeBani),
  };
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: defaults,
  });
  const dirty = form.formState.isDirty;

  useEffect(() => {
    if (!open) form.reset(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      onBeforeClose={() => !dirty || window.confirm(tu("unsavedChanges"))}
      title={t("editTitle", { code: elevator.code })}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tu("cancel")}
          </Button>
          <Button type="submit" form="edit-elevator" loading={form.formState.isSubmitting}>
            {tu("save")}
          </Button>
        </>
      }
    >
      <UnsavedChangesGuard when={open && dirty} />
      <Form
        id="edit-elevator"
        form={form}
        className="flex flex-col gap-field"
        onSubmit={async () => {
          await new Promise((r) => setTimeout(r, 400));
          toast.add({ tone: "success", title: t("saved") });
          form.reset(form.getValues());
          onOpenChange(false);
        }}
      >
        <div className="grid gap-field sm:grid-cols-2">
          <FormField<Values, "manufacturer">
            name="manufacturer"
            label={t("manufacturer")}
            required
            render={({ invalid, value, onChange, onBlur, name, ref: _ref, ...p }) => (
              <Select
                {...p}
                name={name}
                invalid={invalid}
                value={value}
                onChange={(v) => {
                  onChange(v ?? "");
                  onBlur();
                }}
                options={["OTIS", "KONE", "Schindler", "Mogilevliftmash", "Liftmontaj"].map(
                  (m) => ({ value: m, label: m }),
                )}
              />
            )}
          />
          <FormField<Values, "model">
            name="model"
            label={t("model")}
            required
            render={({ invalid, ...f }) => <Input {...f} invalid={invalid} />}
          />
          <FormField<Values, "capacityKg">
            name="capacityKg"
            label={t("capacity")}
            required
            render={({ invalid, ...f }) => (
              <Input {...f} inputMode="numeric" suffix="kg" invalid={invalid} />
            )}
          />
          <FormField<Values, "stops">
            name="stops"
            label={t("stops")}
            required
            render={({ invalid, ...f }) => <Input {...f} inputMode="numeric" invalid={invalid} />}
          />
        </div>
        <FormField<Values, "technician">
          name="technician"
          label={t("technician")}
          required
          render={({ invalid, value, onChange, name, ref: _ref, onBlur: _b, ...p }) => (
            <Select
              {...p}
              name={name}
              invalid={invalid}
              value={value}
              onChange={(v) => onChange(v ?? "")}
              options={TECHNICIANS.map((x) => ({ value: x, label: x }))}
            />
          )}
        />
        {permissions.has("register.fee.write") ? (
          <FormField<Values, "monthlyFeeBani">
            name="monthlyFeeBani"
            label={t("monthlyFee")}
            hint={t("feeHint")}
            render={({ invalid, value, onChange, ref: _ref, name: _n, ...p }) => (
              <MoneyInput {...p} invalid={invalid} value={value ?? null} onChange={onChange} />
            )}
          />
        ) : null}
      </Form>
    </Drawer>
  );
}
