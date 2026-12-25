"use client";

import { Mic, Square, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Button, IconButton } from "../primitives/button";

/** Recorded formats, best first: iPhone and Safari record MP4 audio, Chrome WebM. */
const FORMATS = [
  { mime: "audio/mp4", ext: "m4a" },
  { mime: "audio/webm;codecs=opus", ext: "webm" },
  { mime: "audio/webm", ext: "webm" },
] as const;
/** A voice note stops by itself after five minutes (about 5 MB). */
export const VOICE_MAX_SECONDS = 300;

function supportedFormat(): (typeof FORMATS)[number] | null {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") return null;
  if (!navigator.mediaDevices?.getUserMedia) return null;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime)) ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (s: number) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

function fileName(ext: string, at: Date): string {
  const d = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`;
  const t = `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `voice-${d}-${t}.${ext}`;
}

function releaseStream(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop());
}

function stopRecorder(media: MediaRecorder | null): void {
  if (media && media.state !== "inactive") media.stop();
}

/**
 * "Voice note" beside the file buttons (2026-12-14): records from the
 * microphone with the browser's own MediaRecorder (no library) and hands the
 * finished recording to the uploader as a file. Hidden where the browser
 * can't record. Nothing leaves the phone until the recording is stopped.
 */
export function VoiceRecorder({
  onFile,
  disabled = false,
  size,
  className,
  maxSeconds = VOICE_MAX_SECONDS,
  bitsPerSecond,
  startLabel,
  stopLabel,
  onRecording,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  /** The start button's size (the phone lift page uses "lg"). */
  size?: "sm" | "md" | "lg";
  className?: string;
  /** The recording stops by itself, and is kept, after this long. */
  maxSeconds?: number;
  /** Audio quality; the browser's own choice when missing. */
  bitsPerSecond?: number;
  /** Other words for the two buttons ("Voice note" and "Stop" by default). */
  startLabel?: string;
  stopLabel?: string;
  /** Told when the microphone starts and stops. */
  onRecording?: (recording: boolean) => void;
}) {
  const t = useTranslations("ui.files.voice");
  const [supported, setSupported] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [denied, setDenied] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(true);
  const mounted = useRef(false);
  const starting = useRef(false);
  const onFileRef = useRef(onFile);
  useEffect(() => {
    onFileRef.current = onFile;
  });

  // After mount only: the server render can't know what the browser supports.
  useEffect(() => {
    const id = window.setTimeout(() => setSupported(supportedFormat() !== null), 0);
    return () => window.clearTimeout(id);
  }, []);

  const recording = seconds !== null;
  const onRecordingRef = useRef(onRecording);
  useEffect(() => {
    onRecordingRef.current = onRecording;
  });
  useEffect(() => {
    onRecordingRef.current?.(recording);
  }, [recording]);
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setSeconds((s) => (s ?? 0) + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  // At the limit the note stops by itself and is kept.
  useEffect(() => {
    if (seconds !== null && seconds >= maxSeconds) stopRecorder(recorder.current);
  }, [seconds, maxSeconds]);

  // Leaving the form mid-recording drops the recording and frees the microphone.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      keep.current = false;
      stopRecorder(recorder.current);
    };
  }, []);

  const start = async () => {
    const format = supportedFormat();
    if (!format || starting.current || recorder.current) return;
    starting.current = true;
    setDenied(false);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The form closed while the phone asked for the microphone.
      if (!mounted.current) {
        releaseStream(stream);
        return;
      }
      const media = new MediaRecorder(stream, {
        mimeType: format.mime,
        ...(bitsPerSecond ? { audioBitsPerSecond: bitsPerSecond } : {}),
      });
      const chunks: Blob[] = [];
      const startedAt = new Date();
      const owned = stream;
      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      media.onstop = () => {
        releaseStream(owned);
        recorder.current = null;
        if (!mounted.current) return;
        setSeconds(null);
        if (!keep.current || chunks.length === 0) return;
        const type = format.mime.split(";")[0] ?? format.mime;
        onFileRef.current(
          new File(chunks, fileName(format.ext, startedAt), { type, lastModified: Date.now() }),
        );
      };
      keep.current = true;
      media.start(1000);
      recorder.current = media;
      setSeconds(0);
    } catch {
      // Refused, or the browser could not start recording: free the microphone.
      if (stream) releaseStream(stream);
      if (mounted.current) setDenied(true);
    } finally {
      starting.current = false;
    }
  };

  const stop = (save: boolean) => {
    keep.current = save;
    stopRecorder(recorder.current);
  };

  if (!supported) return null;
  if (recording) {
    return (
      <div
        className="flex items-center gap-2 rounded-md border border-danger bg-danger-subtle px-3 py-1.5"
        role="status"
        aria-live="polite"
      >
        <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-danger-solid" />
        <span className="text-body font-medium text-text tabular-nums">
          {t("recording", { time: clock(seconds) })}
        </span>
        <Button type="button" size="sm" iconLeft={<Square />} onClick={() => stop(true)}>
          {stopLabel ?? t("stop")}
        </Button>
        <IconButton type="button" size="sm" label={t("discard")} onClick={() => stop(false)}>
          <X />
        </IconButton>
      </div>
    );
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={size}
        className={className}
        iconLeft={<Mic />}
        disabled={disabled}
        onClick={() => void start()}
      >
        {startLabel ?? t("record")}
      </Button>
      {denied ? (
        <p role="alert" className="basis-full text-secondary text-danger">
          {t("denied")}
        </p>
      ) : null}
    </>
  );
}
