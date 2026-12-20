"use client";

import { Camera, CircleAlert, CircleCheck, Paperclip, RotateCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { cn } from "../lib/cn";
import { Button, IconButton } from "../primitives/button";
import { Spinner } from "../primitives/spinner";
import { formatBytes } from "./format-bytes";
import { browserTransport, runUpload, UploadError, type UploadTransport } from "./upload-client";
import { useFileDrop } from "./use-file-drop";
import { VoiceRecorder } from "./voice-recorder";

/**
 * Direct upload of photos, videos and PDFs (ADR-022): each file goes from
 * the browser straight to the storage with progress, then the server checks
 * it. A native file input (no drop-zone library), with an optional camera
 * button on phones. The form gets the ids of the files that uploaded; a file
 * still being checked counts (it is served once verified).
 */
export interface FileUploaderProps {
  /** The upload purpose the API knows, e.g. "servicing.media". */
  purpose: string;
  /** For the file picker, e.g. "image/*,video/*,application/pdf". */
  accept: string;
  /** Shows "Add files", the file picker (default). Off: only the camera, voice or handed-over files. */
  picker?: boolean;
  /** Shows a camera button that opens the phone's camera directly. */
  camera?: boolean;
  /** Shows "Voice note": records from the microphone and uploads it as an audio file. */
  voice?: boolean;
  maxFiles?: number;
  /**
   * Files to upload as soon as the uploader opens (a voice note or video
   * recorded from a page's own button before its form opened). Read once.
   */
  initialFiles?: readonly File[];
  /** The limits in words, under the buttons. */
  hint?: React.ReactNode;
  label: React.ReactNode;
  /**
   * Also takes files dragged onto it from the computer (a dashed area with
   * "or drop files here"). Dropped folders are skipped.
   */
  droppable?: boolean;
  /** `failed` counts the files that did not upload, so a caller can wait for a retry. */
  onChange(state: { fileIds: string[]; busy: boolean; failed: number }): void;
  disabled?: boolean;
  transport?: UploadTransport;
  className?: string;
}

type ItemState = "uploading" | "checking" | "ready" | "pending" | "failed";

interface Item {
  key: string;
  file: File;
  state: ItemState;
  progress: number;
  fileId?: string;
  error?: string;
}

export function FileUploader({
  purpose,
  accept,
  picker = true,
  camera = false,
  voice = false,
  maxFiles = 20,
  initialFiles,
  hint,
  label,
  droppable = false,
  onChange,
  disabled = false,
  transport = browserTransport,
  className,
}: FileUploaderProps) {
  const t = useTranslations("ui.files");
  const problems = useTranslations("problems");
  const id = useId();
  const [items, setItems] = useState<Item[]>([]);
  const pick = useRef<HTMLInputElement>(null);
  const shoot = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const seq = useRef(0);

  const update = useCallback((key: string, patch: Partial<Item>) => {
    setItems((all) => all.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }, []);

  // Tell the parent only when the ids or "busy" change, not on every progress tick.
  const fileIds = items.flatMap((i) =>
    (i.state === "ready" || i.state === "pending") && i.fileId ? [i.fileId] : [],
  );
  // Handed-over files count as busy before their upload starts, so the form can't submit without them.
  const [seeding, setSeeding] = useState(() => (initialFiles?.length ?? 0) > 0);
  const busy = seeding || items.some((i) => i.state === "uploading" || i.state === "checking");
  const failed = items.filter((i) => i.state === "failed").length;
  const idsKey = fileIds.join(",");
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  useEffect(() => {
    onChangeRef.current({ fileIds: idsKey ? idsKey.split(",") : [], busy, failed });
  }, [idsKey, busy, failed]);

  useEffect(() => {
    const all = controllers.current;
    return () => all.forEach((controller) => controller.abort());
  }, []);

  const start = useCallback(
    (key: string, file: File) => {
      const controller = new AbortController();
      controllers.current.set(key, controller);
      update(key, { state: "uploading", progress: 0, error: undefined, fileId: undefined });
      runUpload(
        transport,
        file,
        purpose,
        {
          onBegun: (fileId) => update(key, { fileId }),
          onProgress: (progress) => update(key, { progress }),
          onChecking: () => update(key, { state: "checking", progress: 1 }),
        },
        controller.signal,
      )
        .then(({ fileId, status }) =>
          update(key, { fileId, state: status === "verified" ? "ready" : "pending" }),
        )
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const code = error instanceof UploadError ? error.problem.code : "upload_network";
          update(key, { state: "failed", error: code });
        })
        .finally(() => {
          if (controllers.current.get(key) === controller) controllers.current.delete(key);
        });
    },
    [purpose, transport, update],
  );

  // Counted outside React state, so two quick picks can't pass maxFiles.
  const count = useRef(0);
  const add = (list: FileList | readonly File[] | null) => {
    if (!list) return;
    const room = Math.max(0, maxFiles - count.current);
    const added = Array.from(list)
      .slice(0, room)
      .map((file) => ({
        key: `f${(seq.current += 1)}`,
        file,
        state: "uploading" as const,
        progress: 0,
      }));
    count.current += added.length;
    setItems((all) => [...all, ...added]);
    for (const item of added) start(item.key, item.file);
  };

  // Start the handed-over files once, after mount (a timer, so a development
  // double mount that aborts uploads on cleanup doesn't lose them).
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  });
  const initial = useRef(initialFiles);
  useEffect(() => {
    const files = initial.current;
    if (!files || files.length === 0) return;
    const timer = window.setTimeout(() => {
      initial.current = undefined;
      addRef.current(files);
      setSeeding(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const remove = (key: string) => {
    controllers.current.get(key)?.abort();
    count.current -= 1;
    setItems((all) => all.filter((item) => item.key !== key));
  };

  const full = items.length >= maxFiles;
  const drop = useFileDrop(({ files }) => add(files), {
    enabled: droppable && !disabled && !full,
  });
  const message = (code: string) =>
    problems.has(code) ? problems(code) : problems("upload_network");

  return (
    <div
      className={cn(
        "flex flex-col gap-3",
        droppable && "rounded-md border border-dashed border-border p-3",
        drop.over && "border-primary bg-primary-subtle",
        className,
      )}
      data-slot="file-uploader"
      {...(droppable ? drop.props : {})}
    >
      <span id={`${id}-label`} className="text-label font-medium text-text">
        {label}
      </span>
      {(picker || camera || voice) && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-labelledby={`${id}-label`}
        >
          {picker && (
            <>
              <input
                ref={pick}
                type="file"
                accept={accept}
                multiple
                hidden
                data-testid="file-uploader-input"
                onChange={(event) => {
                  add(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                variant="secondary"
                iconLeft={<Paperclip />}
                disabled={disabled || full}
                onClick={() => pick.current?.click()}
              >
                {t("add")}
              </Button>
            </>
          )}
          {camera && (
            <>
              <input
                ref={shoot}
                type="file"
                accept="image/*,video/*"
                capture="environment"
                hidden
                onChange={(event) => {
                  add(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                variant="secondary"
                iconLeft={<Camera />}
                disabled={disabled || full}
                onClick={() => shoot.current?.click()}
              >
                {t("camera")}
              </Button>
            </>
          )}
          {voice && <VoiceRecorder disabled={disabled || full} onFile={(file) => add([file])} />}
        </div>
      )}
      {droppable && <p className="text-secondary text-text-muted">{t("dropHere")}</p>}
      {hint && <p className="text-secondary text-text-muted">{hint}</p>}
      {items.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t("list")}>
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-3 rounded-md border border-border bg-surface px-3 py-2"
            >
              <StateIcon state={item.state} label={t(`state.${item.state}`)} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-body text-text">{item.file.name}</span>
                <span
                  className={cn(
                    "text-secondary",
                    item.state === "failed" ? "text-danger" : "text-text-muted",
                  )}
                  aria-live="polite"
                >
                  {item.state === "failed" && item.error
                    ? message(item.error)
                    : `${formatBytes(item.file.size)} · ${t(`state.${item.state}`)}`}
                </span>
                {item.state === "uploading" && (
                  <div
                    role="progressbar"
                    aria-label={t("progress", { name: item.file.name })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(item.progress * 100)}
                    className="h-1 overflow-hidden rounded-full bg-surface-muted"
                  >
                    <div
                      className="h-full bg-primary-solid transition-[width]"
                      style={{ width: `${Math.round(item.progress * 100)}%` }}
                    />
                  </div>
                )}
              </div>
              {item.state === "failed" && (
                <IconButton
                  label={t("retry", { name: item.file.name })}
                  size="sm"
                  onClick={() => start(item.key, item.file)}
                  disabled={disabled}
                >
                  <RotateCw />
                </IconButton>
              )}
              <IconButton
                label={t("remove", { name: item.file.name })}
                size="sm"
                onClick={() => remove(item.key)}
                disabled={disabled}
              >
                <X />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StateIcon({ state, label }: { state: ItemState; label: string }) {
  if (state === "ready")
    return <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />;
  if (state === "failed")
    return <CircleAlert aria-hidden className="size-5 shrink-0 text-danger" />;
  return <Spinner className="size-5 shrink-0" label={label} />;
}
