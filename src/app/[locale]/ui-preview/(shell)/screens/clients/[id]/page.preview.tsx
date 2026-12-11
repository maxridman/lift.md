import { ClientDetailScreen } from "@/dev/preview/screens/client-detail-screen";

export default async function ClientDetailPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ClientDetailScreen id={id} />;
}
