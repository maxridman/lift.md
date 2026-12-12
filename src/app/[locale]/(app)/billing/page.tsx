import { redirect } from "@/i18n/navigation";

/** /billing opens the months list. */
export default async function BillingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect({ href: "/billing/periods", locale });
}
