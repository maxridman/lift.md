"use client";

import { ScanLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import { scannedTarget, type ScannedTarget } from "@/platform/qr/scan-text";
import { Button, Dialog, useToast } from "@/ui";

import { inTelegram, loadTelegram } from "./telegram";

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorClass = new (options: { formats: string[] }) => Detector;

function detectorClass(): DetectorClass | null {
  const found = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  return found ?? null;
}

/**
 * "Scan sticker" on the field home (ADR-066): Telegram's own scanner inside
 * the Mini App; the browser's BarcodeDetector where it exists (Android
 * Chrome); otherwise a hint to type the code or use the camera app. Only our
 * sticker links and lift codes open anything (scannedTarget).
 */
export function ScanButton({ origins }: { origins: readonly string[] }) {
  const t = useTranslations("field");
  const router = useRouter();
  const toast = useToast();
  const [cameraOpen, setCameraOpen] = useState(false);

  function open(target: ScannedTarget) {
    // A sticker goes through /e/{token}, which logs the scan, then opens the lift.
    if (target.kind === "sticker") window.location.assign(target.path);
    else router.push(`/m?lift=${encodeURIComponent(target.code)}`);
  }

  function handle(text: string): boolean {
    const target = scannedTarget(text, origins);
    if (!target) {
      toast.add({ tone: "warning", title: t("notSticker") });
      return false;
    }
    open(target);
    return true;
  }

  async function start() {
    if (inTelegram()) {
      const app = await loadTelegram();
      if (app?.isVersionAtLeast("6.4")) {
        app.showScanQrPopup({ text: t("scanTitle") }, (text) => {
          const done = handle(text);
          if (done) app.closeScanQrPopup();
          return done;
        });
        return;
      }
    }
    if (detectorClass() && "mediaDevices" in navigator) {
      setCameraOpen(true);
      return;
    }
    toast.add({ tone: "info", title: t("scanUnavailable") });
  }

  return (
    <>
      <Button size="lg" onClick={() => void start()}>
        <ScanLine aria-hidden />
        {t("scanSticker")}
      </Button>
      {cameraOpen ? (
        <CameraScanner
          onText={(text) => {
            if (handle(text)) setCameraOpen(false);
          }}
          onClose={() => setCameraOpen(false)}
          onDenied={() => {
            setCameraOpen(false);
            toast.add({ tone: "warning", title: t("cameraDenied") });
          }}
        />
      ) : null}
    </>
  );
}

function CameraScanner({
  onText,
  onClose,
  onDenied,
}: {
  onText: (text: string) => void;
  onClose: () => void;
  onDenied: () => void;
}) {
  const t = useTranslations("field");
  const video = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onText, onDenied });
  useEffect(() => {
    handlers.current = { onText, onDenied };
  });

  useEffect(() => {
    const Detector = detectorClass();
    if (!Detector) return;
    const detector = new Detector({ formats: ["qr_code"] });
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let stopped = false;
    let last = "";
    let lastAt = 0;
    let busy = false;
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (media) => {
        stream = media;
        if (stopped || !video.current) return;
        video.current.srcObject = media;
        await video.current.play();
        if (stopped) return;
        timer = window.setInterval(() => {
          if (!video.current || busy) return;
          busy = true;
          detector
            .detect(video.current)
            .then((codes) => {
              const text = codes[0]?.rawValue;
              // The same wrong code is reported once every 3 seconds, not every 300 ms.
              if (text && (text !== last || Date.now() - lastAt > 3000)) {
                last = text;
                lastAt = Date.now();
                handlers.current.onText(text);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              busy = false;
            });
        }, 300);
      })
      .catch(() => handlers.current.onDenied());
    return () => {
      stopped = true;
      if (timer) window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())} title={t("scanTitle")}>
      <video
        ref={video}
        aria-label={t("scanTitle")}
        className="aspect-square w-full rounded-md bg-chrome-topbar object-cover"
        muted
        playsInline
      />
    </Dialog>
  );
}
