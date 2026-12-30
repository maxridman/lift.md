/*
 * Public surface of the UI kit. App, module and dev code import from "@/ui"
 * only (lint-enforced); registry and statuses in docs/UI-COMPONENTS.md.
 */
export { cn } from "./lib/cn";
export { sortByLabel } from "./lib/sort-options";
export { BrandLogo, brand } from "./brand";

// Primitives (TailAdmin-based)
export { Alert, type AlertTone } from "./primitives/alert";
export { Avatar } from "./primitives/avatar";
export { Badge, type BadgeTone } from "./primitives/badge";
export { Button, IconButton, buttonVariants, type ButtonProps } from "./primitives/button";
export { Card } from "./primitives/card";
export { FoldCard } from "./primitives/fold-card";
export { Checkbox, Switch } from "./primitives/checkbox";
export { Dialog, DialogClose, Drawer } from "./primitives/dialog";
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./primitives/dropdown-menu";
export { Field, Label, type FieldControlProps } from "./primitives/field";
export { Icon } from "./primitives/icon";
export { Input, Textarea } from "./primitives/input";
export { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "./primitives/popover";
export { ProgressBar } from "./primitives/progress-bar";
export { RadioGroup, type RadioOption } from "./primitives/radio-group";
export { Select, type SelectOption } from "./primitives/select";
export { Separator } from "./primitives/separator";
export { Skeleton } from "./primitives/skeleton";
export { Spinner } from "./primitives/spinner";
export { Tabs, type TabItem } from "./primitives/tabs";
export { ToastProvider, useToast, type ToastTone } from "./primitives/toast";
export { Tooltip, TooltipProvider } from "./primitives/tooltip";

// Layout
export { AppShell, type AppShellProps } from "./layout/app-shell";
export { Breadcrumbs, type BreadcrumbItem } from "./layout/breadcrumbs";
export { FieldLayout } from "./layout/field-layout";
export { type SearchResult } from "./layout/global-search";
export {
  NavigationBar,
  NavigationWindow,
  PendingNavigationProvider,
} from "./layout/navigation-progress";
export { MobileNav } from "./layout/mobile-nav";
export {
  activeItemHref,
  filterNav,
  flattenNav,
  isActiveHref,
  type NavGroup,
  type NavItem,
} from "./layout/nav/nav";
export { type NotificationItem } from "./layout/notification-bell";
export { PageHeader } from "./layout/page-header";
export { RouteTabs, type RouteTab } from "./layout/route-tabs";
export {
  type PreferenceChange,
  PreferencesProvider,
  type PreferencesSync,
  usePreferences,
  type ViewResult,
} from "./layout/preferences-context";
export { ShellProvider, useDensity, usePermissions, useShell } from "./layout/shell-context";
export { type ShellUser } from "./layout/user-menu";

// Data display
export {
  DataTable,
  type BulkAction,
  type DataTableColumn,
  type RowTone,
  type SortableColumn,
} from "./data/data-table/data-table";
export * from "./data/data-table/state/table-state";
export {
  countQuery,
  filterRows,
  type FilterSpec,
  inList,
  runQuery,
  type QuerySpec,
  sortRows,
  type SortValue,
} from "./data/data-table/state/in-memory-query";
export { useTableUrlState } from "./data/data-table/use-table-url-state";
export {
  nextSort,
  SortButton,
  type SortDirection,
  sortDirection,
  SortTh,
  useRowSort,
} from "./data/sort-header";
export { DateText } from "./data/date-text";
export { DescriptionList, type DescriptionItem } from "./data/description-list";
export { FilterBar, type FilterDef } from "./data/filter-bar";
export { type ImageMarker, ImageMarkers } from "./data/image-markers";
export { ArrangeGrid, type ArrangeGridProps, type ArrangeItem } from "./data/arrange-grid";
export { KpiCard } from "./data/kpi-card";
export { type LabelDrawing, LabelPicture } from "./data/label-picture";
export { MoneyText } from "./data/money-text";
export {
  MonthStrip,
  type MonthStripDay,
  type MonthStripPeriod,
  monthStripDays,
} from "./data/month-strip";
export {
  RosterGrid,
  type RosterGridDay,
  type RosterGridProps,
  type RosterGridRow,
} from "./data/roster-grid";
export { StatusTile, type StatusTileState } from "./data/status-tile";
export { Pagination } from "./data/pagination";
export { hasRemoteImages, SafeHtmlFrame, type SafeHtmlFrameProps } from "./data/safe-html-frame";
export { PdfFrame, type PdfFrameProps } from "./data/pdf-frame";
export { EmptyState, ErrorState } from "./data/states";
export { StatusBadge, useStatusLabel } from "./data/status-badge";
export { FinancialSummary, type FinancialRow } from "./data/financial-summary";
export { Timeline, type TimelineItem } from "./data/timeline";
export {
  KanbanBoard,
  type KanbanBoardProps,
  type KanbanColumn,
  type KanbanMove,
  moveInLayout,
} from "./data/kanban-board";
export { STATUS_MAP, type StatusDomain, type StatusOf } from "./data/status-map";

// Forms
export { ConfirmDialog } from "./forms/confirm-dialog";
export { DateInput } from "./forms/date-input";
export { DateRangePicker, isValidRange, type DateRange } from "./forms/date-range-picker";
export { Form, FormField, useFieldError } from "./forms/form";
export { MoneyInput } from "./forms/money-input";
export { SearchableSelect, type SearchableOption } from "./forms/searchable-select";
export { MultiSelect, type MultiSelectProps } from "./forms/multi-select";
export {
  SearchCombobox,
  type SearchComboboxOption,
  type SearchComboboxProps,
} from "./forms/search-combobox";
export { LookupInput, type LookupInputProps, type LookupOption } from "./forms/lookup-input";
export { UnsavedChangesGuard } from "./forms/unsaved-changes-guard";
export { FormDrawer } from "./forms/form-drawer";
export { callAction, useProblem } from "./forms/use-problem";
export { announceSaved, SAVED_EVENT } from "./forms/saved-event";
export { useIdempotencyKey } from "./forms/use-idempotency-key";
export { FileUploader, type FileUploaderProps } from "./files/file-uploader";
export { VOICE_MAX_SECONDS, VoiceRecorder } from "./files/voice-recorder";
export { FilePicker } from "./files/file-picker";
export { useRefreshWhile } from "./patterns/use-refresh-while";
export { LIVE_REFRESH_MS, useLiveRefresh } from "./patterns/use-live-refresh";
export { NEW_VERSION_CHECK_MS, NewVersionNotice } from "./patterns/new-version-notice";
export { type DroppedFiles, type FileDrop, useFileDrop } from "./files/use-file-drop";
export { fileHref, FileList, MediaGallery, type StoredFileItem } from "./files/file-list";
export { MediaViewer } from "./files/media-viewer";
export { formatBytes } from "./files/format-bytes";
export {
  browserTransport,
  runUpload,
  UploadError,
  type UploadTransport,
} from "./files/upload-client";
export { encodeMessage, zodErrorMap } from "./forms/zod-messages";

// Patterns
export { PermissionGate } from "./patterns/permission-gate";
export {
  PermissionMatrix,
  type PermissionMatrixAction,
  type PermissionMatrixLabels,
  type PermissionMatrixRow,
  type PermissionMatrixSection,
} from "./patterns/permission-matrix";
export {
  type PermissionItem,
  PermissionSearch,
  type PermissionSection,
  PermissionSectionHead,
  usePermissionSections,
} from "./patterns/permission-sections";

// Calendar (ADR-099)
export { Calendar } from "./calendar/calendar";
export {
  CALENDAR_VIEWS,
  type CalendarEntry,
  type CalendarMove,
  type CalendarProps,
  type CalendarRange,
  type CalendarSlot,
  type CalendarTone,
  type CalendarView,
} from "./calendar/types";
// Maps (ADR-071)
export { LocationPicker, MapView } from "./map/map-view";
export type {
  LatLon,
  LocationPickerProps,
  MapPin,
  MapPinState,
  MapStyleUrls,
  MapViewProps,
  OwnPosition,
} from "./map/types";

// Charts
export { BarChart, ChartLegend, DonutChart, LineChart, Sparkline } from "./charts/chart";
export type { ChartDatum, ChartFormat, ChartSeries } from "./charts/types";
export {
  SchemaFormDrawer,
  useActionRunner,
  type FieldKind,
  type FieldSpec,
  type FormFiller,
  type SchemaFormDrawerProps,
} from "./forms/schema-form-drawer";
