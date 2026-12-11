import { cookies } from "next/headers";
import { PREVIEW_ROLE_COOKIE, PREVIEW_USERS, previewPermissions } from "@/dev/preview/roles";
import { DashboardScreen } from "@/dev/preview/screens/dashboard-screen";

export default async function DashboardPreviewPage() {
  const { role } = previewPermissions((await cookies()).get(PREVIEW_ROLE_COOKIE)?.value);
  return <DashboardScreen userName={PREVIEW_USERS[role].name} />;
}
