"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Avatar, Button, useActionRunner, useToast } from "@/ui";

import { removeUserPhotoAction, setUserPhotoAction } from "../actions";
import { squarePhoto } from "./square-photo";

/**
 * A user's photo with Upload and Remove (Max 2026-12-30, ADR-120): on one's own
 * profile, and on any user's page for a Global Admin. Others see it only.
 */
export function UserPhotoEditor({
  userId,
  name,
  image,
  canChange,
}: {
  userId: string;
  name: string;
  image: string | null;
  canChange: boolean;
}) {
  const t = useTranslations("userPhoto");
  const run = useActionRunner();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
    } catch {
      // The runner has shown the reason.
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    const jpeg = await squarePhoto(file).catch(() => null);
    if (!jpeg) {
      toast.add({ tone: "danger", title: t("unreadable") });
      return;
    }
    await run(() => setUserPhotoAction({ userId, jpeg }), t("saved"));
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} src={image ?? undefined} size="xl" />
      {canChange ? (
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label={t("title")}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                // The same file can be chosen again after a mistake.
                event.currentTarget.value = "";
                if (file) void act(() => upload(file));
              }}
            />
            <Button
              data-guide="user-photo.upload"
              variant="secondary"
              iconLeft={<ImageUp />}
              loading={busy}
              onClick={() => input.current?.click()}
            >
              {t(image ? "change" : "upload")}
            </Button>
            {image ? (
              <Button
                variant="ghost"
                iconLeft={<Trash2 />}
                disabled={busy}
                onClick={() =>
                  void act(() => run(() => removeUserPhotoAction({ userId }), t("removed")))
                }
              >
                {t("remove")}
              </Button>
            ) : null}
          </div>
          <p className="text-secondary text-text-muted">{t("hint")}</p>
        </div>
      ) : null}
    </div>
  );
}
