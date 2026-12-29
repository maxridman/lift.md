"use client";
import { Bell, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import {
  Calendar,
  type CalendarEntry,
  type CalendarView,
  MultiSelect,
  MediaGallery,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DateInput,
  DateText,
  Dialog,
  Drawer,
  FormDrawer,
  EmptyState,
  ErrorState,
  Field,
  FilePicker,
  IconButton,
  Input,
  KanbanBoard,
  type KanbanMove,
  ImageMarkers,
  KpiCard,
  LabelPicture,
  PdfFrame,
  type LatLon,
  LocationPicker,
  type MapPin,
  MapView,
  MoneyInput,
  MoneyText,
  MonthStrip,
  RosterGrid,
  PageHeader,
  RouteTabs,
  RadioGroup,
  Select,
  ProgressBar,
  Skeleton,
  Sparkline,
  STATUS_MAP,
  StatusBadge,
  StatusTile,
  Switch,
  Tabs,
  Textarea,
  Tooltip,
  useToast,
  type StatusDomain,
} from "@/ui";
import type { IsoDate } from "@/platform/dates";
import { DEFAULT_MAP_STYLES } from "@/platform/map";
import { previewMarker } from "../marker";

export { previewMarker };

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-section-title text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

const SWATCHES = [
  "bg-primary-solid",
  "bg-emphasis",
  "bg-surface",
  "bg-surface-muted",
  "bg-success",
  "bg-warning",
  "bg-danger",
  "bg-info",
  "bg-idle",
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
];

const DEMO_PINS: readonly MapPin[] = [
  { id: "b1", lat: 47.0245, lon: 28.8322, state: "working", label: "str. Ion Creangă 49" },
  { id: "b2", lat: 47.0262, lon: 28.8355, state: "working", label: "str. Ion Creangă 62" },
  { id: "b3", lat: 47.0011, lon: 28.8582, state: "stopped", label: "bd. Dacia 24" },
  { id: "b4", lat: 46.9987, lon: 28.8621, state: "unchecked", label: "bd. Dacia 40" },
  { id: "b5", lat: 47.0547, lon: 28.8679, state: "working", label: "str. Studenților 7" },
  { id: "b6", lat: 47.0412, lon: 28.8964, state: "unchecked", label: "str. Alecu Russo 15" },
  { id: "b7", lat: 47.7617, lon: 27.9289, state: "working", label: "Bălți, str. Independenței 3" },
];

function MapsDemo() {
  const t = useTranslations("preview.showcase");
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<LatLon | null>({ lat: 47.0245, lon: 28.8322 });
  const pin = DEMO_PINS.find((p) => p.id === selected);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <MapView
          pins={DEMO_PINS}
          label={t("maps")}
          styles={DEFAULT_MAP_STYLES}
          selectedId={selected}
          onSelect={setSelected}
          height={360}
        />
        <p className="mt-2 text-secondary text-text-muted">{pin ? pin.label : t("mapPick")}</p>
      </Card>
      <Card>
        <LocationPicker
          value={picked}
          onChange={setPicked}
          label={t("mapPicker")}
          styles={DEFAULT_MAP_STYLES}
          height={360}
        />
        <p className="mt-2 text-secondary text-text-muted numeric">
          {picked ? `${picked.lat.toFixed(6)}, ${picked.lon.toFixed(6)}` : "—"}
        </p>
      </Card>
    </div>
  );
}

export function ShowcaseScreen() {
  const t = useTranslations("preview.showcase");
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [formDrawer, setFormDrawer] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [date, setDate] = useState<IsoDate | null>("2026-12-11" as IsoDate);
  const [people, setPeople] = useState<string[]>(["a"]);
  const [fee, setFee] = useState<bigint | null>(125000n);
  const [picked, setPicked] = useState<File | null>(null);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <Section id="typo" title={t("typography")}>
        <Card>
          <div className="flex flex-col gap-3">
            <p className="text-page-title text-text">Page title 26/32</p>
            <p className="text-section-title text-text">Section title 18/26</p>
            <p className="text-card-title text-text">Card title 15/22</p>
            <p className="text-body text-text">
              Body 14/20 — Asociația de Coproprietari „Botanica Nord” · Лифт в подъезде № 3
            </p>
            <p className="text-table text-text-muted">
              Table 13/18 · <MoneyText bani={123456789n} /> · <DateText value="2026-12-11" />
            </p>
            <p className="text-secondary text-text-subtle">Secondary 12/16</p>
            <p className="text-kpi text-text numeric">1 234 567,89</p>
          </div>
        </Card>
      </Section>

      <Section id="colours" title={t("colours")}>
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-7">
          {SWATCHES.map((s) => (
            <div key={s} className="flex flex-col gap-1">
              <div className={`h-12 rounded-md border border-border ${s}`} />
              <span className="truncate text-secondary text-text-muted">
                {s.replace("bg-", "")}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section id="buttons" title={t("buttons")}>
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <Button iconLeft={<Plus />}>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger" iconLeft={<Trash2 />}>
              Danger
            </Button>
            <Button variant="link">Link</Button>
            <Button loading>Loading</Button>
            <Button disabled>Disabled</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Tooltip content={t("tooltip")}>
              <IconButton label={t("tooltip")} variant="secondary">
                <Bell />
              </IconButton>
            </Tooltip>
          </div>
        </Card>
      </Section>

      <Section id="forms" title={t("formElements")}>
        <Card>
          <div className="grid gap-field md:grid-cols-2">
            <Field label="Input" hint={t("hint")}>
              <Input placeholder="bd. Dacia 47/2" />
            </Field>
            <Field label="Invalid" error={t("errorText")} required>
              <Input defaultValue="12345" />
            </Field>
            <Field label="Select">
              {(p) => (
                <Select
                  {...p}
                  placeholder={t("choose")}
                  options={[
                    { value: "a", label: "Chișinău" },
                    { value: "b", label: "Bălți" },
                  ]}
                />
              )}
            </Field>
            <Field label="DateInput">
              {(p) => <DateInput {...p} value={date} onChange={setDate} />}
            </Field>
            <Field label="MoneyInput" hint={fee === null ? "—" : `${fee.toString()} bani`}>
              {(p) => <MoneyInput {...p} value={fee} onChange={setFee} />}
            </Field>
            <Field label="Disabled">
              <Input disabled defaultValue="LS-214/2026" />
            </Field>
            <FilePicker
              label="FilePicker"
              accept=".xml"
              file={picked}
              onPick={setPicked}
              chooseLabel={t("choose")}
              noFileLabel="—"
            />
            <Field label="Textarea" className="md:col-span-2">
              <Textarea placeholder="…" />
            </Field>
            <Field label="MultiSelect" hint="max 3">
              {(p) => (
                <MultiSelect
                  {...p}
                  max={3}
                  placeholder={t("choose")}
                  value={people}
                  onChange={setPeople}
                  options={[
                    { value: "a", label: "Ana Rusu" },
                    { value: "b", label: "Ion Ciobanu" },
                    { value: "c", label: "Maria Lungu" },
                    { value: "d", label: "Victor Popa" },
                  ]}
                />
              )}
            </Field>
            <div className="flex flex-col gap-3">
              <Checkbox label="Checkbox" description={t("hint")} defaultChecked />
              <Switch label="Switch" defaultChecked />
            </div>
            <RadioGroup
              aria-label="Radio"
              defaultValue="a"
              options={[
                { value: "a", label: "Lunar" },
                { value: "b", label: "Trimestrial" },
              ]}
            />
          </div>
        </Card>
      </Section>

      <Section id="status" title={t("status")}>
        <Card>
          <div className="flex flex-col gap-3">
            {(Object.keys(STATUS_MAP) as StatusDomain[]).map((d) => (
              <div key={d} className="flex flex-wrap items-center gap-2">
                <span className="w-36 text-secondary text-text-muted">{d}</span>
                {Object.keys(STATUS_MAP[d]).map((s) => (
                  <StatusBadge key={s} domain={d} status={s as never} />
                ))}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Badge>neutral</Badge>
              <Badge tone="primary" size="md">
                primary md
              </Badge>
              <Avatar name="Maria Rusu" />
              <Avatar name="Олег Кузнецов" size="lg" />
            </div>
            <LabelPicture
              title="LabelPicture"
              label={{
                width: 560,
                height: 256,
                texts: [
                  { x: 260, y: 40, size: 48, text: "L-000001" },
                  { x: 260, y: 110, size: 26, text: "bd. Cuza Vodă 1, Chișinău" },
                  { x: 260, y: 210, size: 20, text: "lift.md" },
                ],
                qrs: [
                  {
                    x: 32,
                    y: 32,
                    scale: 24,
                    rows: [
                      "1111111",
                      "1000001",
                      "1011101",
                      "1011101",
                      "1011101",
                      "1000001",
                      "1111111",
                    ],
                  },
                ],
              }}
            />
            <PdfFrame src="about:blank" title="PdfFrame" openLabel="Open PDF" />
            <div className="max-w-2xl">
              <ImageMarkers
                src="/help/elevator-board/board.en.desktop.jpg"
                alt="ImageMarkers"
                caption="ImageMarkers: a help screenshot with numbered parts"
                width={1440}
                height={900}
                markers={[
                  { n: 1, x: 0.86, y: 0.15, w: 0.12, h: 0.04 },
                  { n: 2, x: 0.19, y: 0.24, w: 0.56, h: 0.05 },
                ]}
              />
            </div>
          </div>
        </Card>
      </Section>

      <Section id="feedback" title={t("feedback")}>
        <div className="grid gap-3 md:grid-cols-2">
          <Alert tone="info" title="Info">
            {t("alertBody")}
          </Alert>
          <Alert tone="success" title="Success" />
          <ProgressBar value={0.4} label="ProgressBar" />
          <Alert tone="warning" title="Warning">
            {t("alertBody")}
          </Alert>
          <Alert
            tone="danger"
            title="Danger"
            action={
              <Button size="sm" variant="secondary">
                {t("retry")}
              </Button>
            }
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(["info", "success", "warning", "danger"] as const).map((tone) => (
            <Button
              key={tone}
              variant="secondary"
              size="sm"
              onClick={() =>
                toast.add({ tone, title: `Toast ${tone}`, description: t("alertBody") })
              }
            >
              Toast {tone}
            </Button>
          ))}
        </div>
      </Section>

      <Section id="overlays" title={t("overlays")}>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setDialog(true)}>
            Dialog
          </Button>
          <Button variant="secondary" onClick={() => setDrawer(true)}>
            Drawer
          </Button>
          <Button variant="secondary" onClick={() => setFormDrawer(true)}>
            FormDrawer
          </Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            ConfirmDialog
          </Button>
        </div>
        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          title="Dialog"
          description={t("alertBody")}
          footer={<Button onClick={() => setDialog(false)}>OK</Button>}
        >
          <p>{t("alertBody")}</p>
        </Dialog>
        <Drawer
          open={drawer}
          onOpenChange={setDrawer}
          title="Drawer"
          footer={<Button onClick={() => setDrawer(false)}>OK</Button>}
        >
          <Skeleton rows={6} />
        </Drawer>
        <FormDrawer
          open={formDrawer}
          onOpenChange={setFormDrawer}
          title="FormDrawer"
          formId="showcase-form-drawer"
          submitting={false}
          dirty={false}
        >
          <form
            id="showcase-form-drawer"
            className="flex flex-col gap-field"
            onSubmit={(e) => {
              e.preventDefault();
              setFormDrawer(false);
            }}
          >
            <Input aria-label="Name" placeholder="Name" />
          </form>
        </FormDrawer>
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={t("confirmTitle")}
          description={t("confirmBody")}
          confirmLabel={t("confirmAction")}
          tone="danger"
          requireReason
          onConfirm={() => undefined}
        />
      </Section>

      <Section id="media" title={t("media")}>
        {/* Preview ids: /api/v1/files has no such files, so tiles show empty here. */}
        <MediaGallery
          size="sm"
          files={[
            { id: "preview-photo-1", name: "Photo 1", mimeType: "image/jpeg" },
            { id: "preview-photo-2", name: "Photo 2", mimeType: "image/jpeg" },
            { id: "preview-video-1", name: "Video 1", mimeType: "video/mp4" },
            { id: "preview-act", name: "act.pdf", mimeType: "application/pdf" },
          ]}
        />
      </Section>

      <Section id="cards" title={t("cards")}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="KPI"
            value={<MoneyText bani={5234500n} />}
            delta={{ text: "+2,1 %", direction: "up", good: true }}
            hint="vs. Oct"
          />
          <KpiCard label="KPI" value="14" delta={{ text: "+3", direction: "up", good: false }} />
          <Card title="Sparkline">
            <Sparkline label="trend" values={[3, 5, 4, 7, 6, 9, 8, 11]} />
          </Card>
          <Card title={t("loading")}>
            <Skeleton rows={3} />
          </Card>
        </div>
      </Section>

      <Section id="states" title={t("states")}>
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyBody")}
              action={<Button size="sm">{t("emptyAction")}</Button>}
            />
          </Card>
          <Card>
            <ErrorState
              code="register.client_not_found"
              requestId="req-7f3a2c"
              onRetry={() => undefined}
            />
          </Card>
        </div>
      </Section>

      <Section id="kanban" title={t("kanban")}>
        <KanbanDemo />
      </Section>

      <Section id="calendar" title="Calendar (Tasks, ADR-099)">
        <CalendarDemo />
      </Section>

      <Section id="roster-grid" title="Roster grid (rosters, ADR-081)">
        <Card>
          <RosterGrid
            caption="Grafic mentenanță, 14 – 20 decembrie"
            personHeading="Tehnician"
            days={["L 14", "Ma 15", "Mi 16", "J 17", "V 18", "S 19", "D 20"].map((label, i) => ({
              iso: `2026-12-${14 + i}`,
              label,
              today: i === 1,
            }))}
            rows={[
              { id: "a", label: "Ion Popescu" },
              { id: "b", label: "Vasile Rusu" },
            ]}
            cell={(row, day) =>
              row === "a" && day === "2026-12-15" ? (
                <StatusBadge domain="elevatorService" status="in_service" />
              ) : null
            }
          />
        </Card>
      </Section>

      <Section id="status-board" title="Month strip, status tiles (Elevator Board)">
        <Card>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge domain="elevatorService" status="in_service" />
              <StatusBadge domain="elevatorService" status="out_broken" />
              <StatusBadge domain="elevatorService" status="out_other" />
            </div>
            <MonthStrip
              daysInMonth={31}
              lastDay={14}
              periods={[
                { fromDay: 1, toDay: 6, excluded: false, hint: "Lipsă curent · facturată" },
                {
                  fromDay: 10,
                  toDay: 11,
                  excluded: true,
                  hint: "Defecțiune · exclusă din facturare",
                },
              ]}
              label="Decembrie 2026: 8 zile oprit, 2 excluse din facturare"
              className="max-w-80"
            />
            <MonthStrip
              size="md"
              daysInMonth={31}
              lastDay={14}
              periods={[{ fromDay: 13, toDay: 14, excluded: false }]}
              label="Decembrie 2026: 2 zile oprit, 0 excluse"
            />
            <div className="flex flex-wrap gap-2">
              <StatusTile
                state="in_service"
                title="L-000121"
                subtitle="Sc. 1"
                label="În Funcțiune"
              />
              <StatusTile
                state="out_broken"
                title="L-000018"
                subtitle="Sc. 1"
                aside="2 z"
                label="Oprit, defect, 2 zile"
              />
              <StatusTile
                state="out_other"
                title="L-000122"
                subtitle="Sc. 2"
                aside="6 z"
                label="Oprit, fără curent, 6 zile, de confirmat"
                marker={<Badge tone="primary">?</Badge>}
              />
            </div>
          </div>
        </Card>
      </Section>

      <Section id="maps" title={t("maps")}>
        <MapsDemo />
      </Section>

      <Section id="tabs" title="Tabs">
        <Tabs
          items={[
            { value: "a", label: "Detalii", content: <Card>A</Card> },
            { value: "b", label: "Istoric", count: 12, content: <Card>B</Card> },
            { value: "c", label: "Fișiere", disabled: true },
          ]}
        />
        <RouteTabs
          label="Pagini"
          tabs={[
            { href: "/ui-preview", label: "Componente" },
            { href: "/ui-preview/screens/clients", label: "Clienți" },
          ]}
        />
      </Section>
    </>
  );
}

interface DemoTask {
  id: string;
  stage: string;
  title: string;
  owner: string;
}

const DEMO_TASKS: DemoTask[] = [
  { id: "t1", stage: "configuration", title: "Măsurarea puțului", owner: "Ion R." },
  { id: "t2", stage: "configuration", title: "Alegerea cabinei", owner: "Instalare" },
  { id: "t3", stage: "ordering", title: "Comanda motorului", owner: "Ana P." },
  { id: "t4", stage: "installation", title: "Montarea ghidajelor", owner: "Instalare" },
];

/** A board that saves nothing: moves land after a short pause; "Fail next" shows the rollback. */
const CALENDAR_DEMO: readonly CalendarEntry[] = [
  {
    id: "m1",
    title: "Weekly planning",
    start: "2026-12-29T09:00",
    end: "2026-12-29T10:00",
    allDay: false,
    tone: "primary",
    detail: "Office, room 2",
  },
  {
    id: "t1",
    title: "Send the December acts",
    start: "2026-12-30",
    allDay: true,
    tone: "warning",
    movable: true,
  },
  {
    id: "t2",
    title: "Order door rollers",
    start: "2026-12-28",
    allDay: true,
    tone: "neutral",
    done: true,
  },
  {
    id: "b1",
    title: "Busy",
    start: "2026-12-31T11:00",
    end: "2026-12-31T12:30",
    allDay: false,
    tone: "busy",
  },
];

function CalendarDemo() {
  const [view, setView] = useState<CalendarView>("week");
  const [date, setDate] = useState("2026-12-29");
  return (
    <Card>
      <Calendar
        label="Calendar"
        emptyText="Nothing planned"
        entries={CALENDAR_DEMO}
        view={view}
        onViewChange={setView}
        date={date}
        onDateChange={setDate}
        onEntryMove={() => Promise.resolve(true)}
      />
    </Card>
  );
}

function KanbanDemo() {
  const t = useTranslations("preview.showcase");
  const [tasks, setTasks] = useState(DEMO_TASKS);
  const [failNext, setFailNext] = useState(false);
  const columns = [
    { id: "configuration", title: t("kanbanColumns.configuration") },
    { id: "ordering", title: t("kanbanColumns.ordering") },
    { id: "procurement", title: t("kanbanColumns.procurement") },
    { id: "installation", title: t("kanbanColumns.installation") },
  ];
  async function onMove({ id, columnId, index }: KanbanMove) {
    await new Promise((r) => setTimeout(r, 300));
    if (failNext) {
      setFailNext(false);
      throw new Error("refused");
    }
    setTasks((all) => {
      const moving = all.find((x) => x.id === id)!;
      const rest = all.filter((x) => x.id !== id);
      const inColumn = rest.filter((x) => x.stage === columnId);
      const before = inColumn[index];
      const at = before ? rest.indexOf(before) : rest.length;
      return [...rest.slice(0, at), { ...moving, stage: columnId }, ...rest.slice(at)];
    });
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="secondary" size="sm" onClick={() => setFailNext(true)} disabled={failNext}>
          {t("kanbanFailNext")}
        </Button>
      </div>
      <KanbanBoard
        aria-label={t("kanban")}
        columns={columns}
        items={tasks}
        getId={(x) => x.id}
        getColumn={(x) => x.stage}
        getLabel={(x) => x.title}
        onMove={onMove}
        renderCard={(x) => (
          <div className="flex flex-col gap-1 py-1">
            <span className="text-body text-text">{x.title}</span>
            <span className="text-secondary text-text-muted">{x.owner}</span>
          </div>
        )}
      />
    </div>
  );
}
