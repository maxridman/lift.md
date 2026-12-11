import { cookies } from "next/headers";
import { PREVIEW_ROLE_COOKIE, previewPermissions } from "@/dev/preview/roles";
import { FieldElevatorScreen } from "@/dev/preview/screens/field-elevator-screen";

export default async function FieldElevatorPreviewPage() {
  const { permissions } = previewPermissions((await cookies()).get(PREVIEW_ROLE_COOKIE)?.value);
  return <FieldElevatorScreen permissions={permissions} />;
}
