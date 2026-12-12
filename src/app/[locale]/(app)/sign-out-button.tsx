"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/ui";

export function SignOutButton({ loginHref }: { loginHref: string }) {
  const t = useTranslations("auth");
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" }).catch(
          () => undefined,
        );
        window.location.assign(loginHref);
      }}
    >
      {t("signOut")}
    </Button>
  );
}
