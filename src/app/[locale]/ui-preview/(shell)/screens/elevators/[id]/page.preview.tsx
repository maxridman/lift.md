import { ElevatorDetailScreen } from "@/dev/preview/screens/elevator-detail-screen";

export default async function ElevatorDetailPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ElevatorDetailScreen id={id} />;
}
