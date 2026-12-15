import { redirect } from "next/navigation";

/** My Tasks moved into Overview > Tasks, filtered to project tasks (CRM revision 2 PR F, ADR-083). */
export default async function MyTasksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/tasks?f.source=project`);
}
