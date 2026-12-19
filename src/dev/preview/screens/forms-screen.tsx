"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Button,
  Card,
  DateInput,
  Form,
  FormField,
  Input,
  MoneyInput,
  PageHeader,
  RadioGroup,
  SearchableSelect,
  SearchCombobox,
  Field,
  LookupInput,
  type LookupOption,
  Select,
  Switch,
  Textarea,
  UnsavedChangesGuard,
  useToast,
  zodErrorMap,
} from "@/ui";
import type { IsoDate } from "@/platform/dates";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";

export { previewMarker };

const schema = z.object({
  kind: z.enum(["ascp", "srl", "ip"]),
  name: z.string().trim().min(3).max(160),
  idno: z.string().regex(/^\d{13}$/, { error: "errors.idno" }),
  buildingType: z.enum(["residential", "commercial"], { error: "errors.required" }),
  city: z.enum(["chisinau", "balti"], { error: "errors.required" }),
  address: z.string().trim().min(5).max(200),
  iban: z
    .string()
    .transform((v) => v.replace(/\s/g, "").toUpperCase())
    .pipe(z.string().regex(/^MD\d{2}[A-Z0-9]{20}$/, { error: "errors.iban" })),
  bank: z.string({ error: "errors.required" }).min(1),
  contractNo: z.string().trim().min(3).max(40),
  contractFrom: z.string({ error: "errors.required" }).regex(/^\d{4}-\d{2}-\d{2}$/),
  monthlyFeeBani: z.bigint({ error: "errors.money" }).positive(),
  contactName: z.string().trim().min(3),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s]{8,16}$/, { error: "errors.invalid" }),
  email: z.email().or(z.literal("")),
  einvoice: z.boolean(),
  notes: z.string().max(1000),
});
type Values = z.input<typeof schema>;

/** Fake state-register hits for the SearchCombobox demo (synthetic). */
const REGISTER = [
  { idno: "1003600044662", name: 'SRL "AUGUSTELIFT"', address: "mun. Chişinău, str. Test 1" },
  {
    idno: "1003600000013",
    name: 'SRL "TEST COMPANIA 1"',
    address: "mun. Chişinău, str. Exemplu 1",
  },
  { idno: "1003600000020", name: 'SRL "TEST COMPANIA 2"', address: "mun. Bălți, str. Exemplu 2" },
];
type RegisterHit = (typeof REGISTER)[number];

async function searchRegister(q: string): Promise<RegisterHit[]> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const needle = q.toLowerCase();
  return REGISTER.filter((c) => c.name.toLowerCase().includes(needle) || c.idno.startsWith(q));
}

/** Fake elevators for the LookupInput demo (synthetic). */
const LIFTS: LookupOption[] = [
  { key: "e1", label: "BO 1000 P 1 · str. Exemplu 1", hint: "SRL TEST 1", values: {} },
  { key: "e2", label: "BO 1001 P 2 · str. Exemplu 2", hint: "SRL TEST 2", values: {} },
];

async function searchLifts(q: string): Promise<LookupOption[]> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return LIFTS.filter((l) => l.label.toLowerCase().includes(q.toLowerCase()));
}

/** LookupInput holds its pick (a form value), unlike SearchCombobox. */
function LookupDemo({ label, hint }: { label: string; hint: string }) {
  const [value, setValue] = useState<LookupOption | null>(null);
  return (
    <Field label={label} hint={hint}>
      {(p) => <LookupInput {...p} value={value} onChange={setValue} load={searchLifts} />}
    </Field>
  );
}

const BANKS = [
  "MAIB",
  "Moldindconbank",
  "Victoriabank",
  "OTP Bank",
  "FinComBank",
  "Eximbank",
  "Energbank",
  "ProCredit Bank",
];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-card-title text-text">{title}</h2>
          <p className="text-secondary text-text-muted">{description}</p>
        </div>
        <div className="flex flex-col gap-field lg:col-span-2">{children}</div>
      </div>
    </Card>
  );
}

export function FormsScreen() {
  const t = useTranslations("preview.form");
  const tl = useTranslations("preview.clients");
  const tc = useTranslations("preview.common");
  const tu = useTranslations("ui");
  const toast = useToast();
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    mode: "onTouched",
    defaultValues: {
      kind: "ascp",
      name: "",
      idno: "",
      address: "",
      iban: "",
      contractNo: "",
      contactName: "",
      phone: "",
      email: "",
      einvoice: true,
      notes: "",
      monthlyFeeBani: undefined as unknown as bigint,
    },
  });
  const dirty = form.formState.isDirty;

  return (
    <>
      <UnsavedChangesGuard when={dirty && !form.formState.isSubmitSuccessful} />
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[
          { label: tc("register") },
          { label: tl("title"), href: screenHref("clients") },
          { label: t("title") },
        ]}
      />
      <Form
        form={form}
        className="flex w-full max-w-content-max flex-col gap-4 pb-24"
        onSubmit={async () => {
          await new Promise((r) => setTimeout(r, 500));
          toast.add({ tone: "success", title: t("saved"), description: t("savedHint") });
          form.reset(form.getValues());
        }}
      >
        <Section title={t("sectionCompany")} description={t("sectionCompanyHint")}>
          <Field label={t("registerSearch")} hint={t("registerSearchHint")}>
            {(p) => (
              <SearchCombobox<RegisterHit>
                {...p}
                load={searchRegister}
                toOption={(c) => ({ key: c.idno, label: c.name, hint: c.idno, detail: c.address })}
                onSelect={(c) => {
                  form.setValue("name", c.name, { shouldDirty: true });
                  form.setValue("idno", c.idno, { shouldDirty: true });
                  form.setValue("address", c.address, { shouldDirty: true });
                }}
              />
            )}
          </Field>
          <LookupDemo label={t("lookupDemo")} hint={t("lookupDemoHint")} />
          <FormField<Values, "kind">
            name="kind"
            label={tl("kind")}
            render={({ value, onChange, id, ...rest }) => (
              <RadioGroup
                aria-labelledby={undefined}
                aria-describedby={rest["aria-describedby"]}
                orientation="horizontal"
                value={value}
                onValueChange={onChange}
                options={(["ascp", "srl", "ip"] as const).map((k) => ({
                  value: k,
                  label: tl(`kinds.${k}`),
                }))}
                id={id}
              />
            )}
          />
          <FormField<Values, "name">
            name="name"
            label={t("legalName")}
            required
            hint={t("legalNameHint")}
            render={({ invalid, ...f }) => (
              <Input {...f} invalid={invalid} autoComplete="organization" />
            )}
          />
          <div className="grid gap-field sm:grid-cols-2">
            <FormField<Values, "idno">
              name="idno"
              label="IDNO"
              required
              render={({ invalid, ...f }) => (
                <Input
                  {...f}
                  invalid={invalid}
                  inputMode="numeric"
                  maxLength={13}
                  className="numeric"
                />
              )}
            />
            <FormField<Values, "buildingType">
              name="buildingType"
              label={tc("buildingType")}
              required
              hint={t("buildingTypeHint")}
              render={({ invalid, value, onChange, onBlur, ref: _r, name, ...p }) => (
                <Select
                  {...p}
                  name={name}
                  invalid={invalid}
                  value={value ?? null}
                  placeholder={t("choose")}
                  onChange={(v) => {
                    onChange(v ?? undefined);
                    onBlur();
                  }}
                  options={(["residential", "commercial"] as const).map((b) => ({
                    value: b,
                    label: tc(`building.${b}`),
                  }))}
                />
              )}
            />
          </div>
          <div className="grid gap-field sm:grid-cols-3">
            <FormField<Values, "city">
              name="city"
              label={tc("cityLabel")}
              required
              render={({ invalid, value, onChange, onBlur, ref: _r, name, ...p }) => (
                <Select
                  {...p}
                  name={name}
                  invalid={invalid}
                  value={value ?? null}
                  placeholder={t("choose")}
                  onChange={(v) => {
                    onChange(v ?? undefined);
                    onBlur();
                  }}
                  options={(["chisinau", "balti"] as const).map((c) => ({
                    value: c,
                    label: tc(`city.${c}`),
                  }))}
                />
              )}
            />
            <FormField<Values, "address">
              name="address"
              label={t("address")}
              required
              className="sm:col-span-2"
              render={({ invalid, ...f }) => (
                <Input
                  {...f}
                  invalid={invalid}
                  placeholder="bd. Dacia 47/2"
                  autoComplete="street-address"
                />
              )}
            />
          </div>
        </Section>

        <Section title={t("sectionBilling")} description={t("sectionBillingHint")}>
          <div className="grid gap-field sm:grid-cols-2">
            <FormField<Values, "iban">
              name="iban"
              label="IBAN"
              required
              render={({ invalid, ...f }) => (
                <Input
                  {...f}
                  invalid={invalid}
                  className="uppercase numeric"
                  placeholder="MD24AG000225100013104168"
                />
              )}
            />
            <FormField<Values, "bank">
              name="bank"
              label={t("bank")}
              required
              render={({ invalid, value, onChange, onBlur: _b, ref: _r, name: _n, ...p }) => (
                <SearchableSelect
                  {...p}
                  invalid={invalid}
                  value={value ?? null}
                  onChange={(v) => onChange(v ?? undefined)}
                  placeholder={t("bankPlaceholder")}
                  options={BANKS.map((b) => ({ value: b, label: b }))}
                />
              )}
            />
          </div>
          <div className="grid gap-field sm:grid-cols-3">
            <FormField<Values, "contractNo">
              name="contractNo"
              label={t("contractNo")}
              required
              render={({ invalid, ...f }) => (
                <Input {...f} invalid={invalid} placeholder="LS-214/2026" />
              )}
            />
            <FormField<Values, "contractFrom">
              name="contractFrom"
              label={t("contractFrom")}
              required
              render={({ invalid, value, onChange, onBlur: _b, ref: _r, name: _n, ...p }) => (
                <DateInput
                  {...p}
                  invalid={invalid}
                  value={(value as IsoDate | undefined) ?? null}
                  onChange={(v) => onChange(v ?? undefined)}
                />
              )}
            />
            <FormField<Values, "monthlyFeeBani">
              name="monthlyFeeBani"
              label={t("monthlyFee")}
              required
              hint={t("monthlyFeeHint")}
              render={({ invalid, value, onChange, onBlur, ref: _r, name: _n, ...p }) => (
                <MoneyInput
                  {...p}
                  invalid={invalid}
                  value={value ?? null}
                  onChange={(v) => {
                    onChange(v ?? undefined);
                    onBlur();
                  }}
                  onInvalidText={() => form.setError("monthlyFeeBani", { message: "errors.money" })}
                />
              )}
            />
          </div>
          <FormField<Values, "einvoice">
            name="einvoice"
            label={t("einvoiceLabel")}
            render={({ value, onChange }) => (
              <Switch
                checked={value}
                onCheckedChange={onChange}
                label={t("einvoice")}
                description={t("einvoiceHint")}
              />
            )}
          />
        </Section>

        <Section title={t("sectionContact")} description={t("sectionContactHint")}>
          <FormField<Values, "contactName">
            name="contactName"
            label={t("contactName")}
            required
            render={({ invalid, ...f }) => <Input {...f} invalid={invalid} autoComplete="name" />}
          />
          <div className="grid gap-field sm:grid-cols-2">
            <FormField<Values, "phone">
              name="phone"
              label={t("phone")}
              required
              render={({ invalid, ...f }) => (
                <Input
                  {...f}
                  invalid={invalid}
                  type="tel"
                  placeholder="+373 69 123 456"
                  autoComplete="tel"
                />
              )}
            />
            <FormField<Values, "email">
              name="email"
              label={t("email")}
              render={({ invalid, ...f }) => (
                <Input {...f} invalid={invalid} type="email" autoComplete="email" />
              )}
            />
          </div>
          <FormField<Values, "notes">
            name="notes"
            label={t("notes")}
            render={({ invalid, ...f }) => <Textarea {...f} invalid={invalid} rows={3} />}
          />
        </Section>

        <div className="sticky bottom-0 z-20 -mx-page-x flex items-center justify-end gap-2 border-t border-border bg-surface/95 px-page-x py-3 backdrop-blur xl:-mx-page-x-desktop xl:px-page-x-desktop">
          {dirty ? (
            <span className="me-auto text-secondary text-text-muted">{t("unsaved")}</span>
          ) : null}
          <Button variant="secondary" onClick={() => form.reset()} disabled={!dirty}>
            {tu("cancel")}
          </Button>
          <Button type="submit" loading={form.formState.isSubmitting}>
            {t("create")}
          </Button>
        </div>
      </Form>
    </>
  );
}
