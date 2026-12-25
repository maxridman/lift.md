import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { staffContacts } from "@/composition";
import { currentActor } from "@/modules/identity";
import { listSignatures, previewSignature } from "@/modules/mail";
import { SignaturesScreen } from "@/modules/mail/ui/signatures-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { previewSignatureAction, saveSignatureAction } from "../../../mail/actions";

export const dynamic = "force-dynamic";

/** Administration > Email Signatures (`mail.signature.manage`; M9, ADR-065). */
export default async function SignaturesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "mail.signature.manage")) notFound();
  const db = getDb();
  const [book, me] = await Promise.all([
    listSignatures(db, actor, { contacts: staffContacts }),
    can(actor, "identity.self.manage") ? staffContacts.own(db, actor) : null,
  ]);
  // The company signature is previewed with the viewer's own name and phone.
  const sample = { name: me?.name ?? "", email: me?.email ?? "", phone: me?.phone ?? null };
  const company = {
    ...sample,
    address: null,
    kind: "company" as const,
    own: book.company,
    html: book.company ? previewSignature(actor, { ...sample, body: book.company }).html : null,
  };
  return (
    <SignaturesScreen
      items={[company, ...book.addresses.map((a) => ({ ...a, email: a.address }))]}
      save={saveSignatureAction}
      preview={previewSignatureAction}
    />
  );
}
