import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { PreviewShell } from "@/dev/preview/preview-shell";
import { PREVIEW_ROLE_COOKIE, previewPermissions } from "@/dev/preview/roles";
import { decodeShellPrefs, SHELL_PREFS_COOKIE } from "@/platform/prefs";

export default async function PreviewShellLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const { role, permissions } = previewPermissions(jar.get(PREVIEW_ROLE_COOKIE)?.value);
  const prefs = decodeShellPrefs(jar.get(SHELL_PREFS_COOKIE)?.value);
  return (
    <PreviewShell role={role} permissions={permissions} prefs={prefs}>
      {children}
    </PreviewShell>
  );
}
