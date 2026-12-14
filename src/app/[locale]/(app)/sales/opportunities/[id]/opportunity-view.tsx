"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { CompanyPicker } from "@/modules/register/ui/company-picker";
import { NewClientBuildingDrawer } from "@/modules/register/ui/new-client-drawer";
import { OpportunityScreen } from "@/modules/sales/ui/opportunity-screen";

import {
  companyForClientFormAction,
  searchCompaniesForClientAction,
} from "../../../register/clients/actions";
import { qualifyWithNewClientAction } from "../../actions";

/**
 * The opportunity page with Qualify > "Add New Client" (Max 2026-12-14). The
 * app joins the two modules: sales owns the lead, register owns the client
 * form and its state-register search. `canAddClient`: the user may add
 * clients and buildings; `canLookup`: may search the state register.
 */
export function OpportunityView({
  canAddClient,
  canLookup,
  ...screen
}: Omit<ComponentProps<typeof OpportunityScreen>, "newClient"> & {
  canAddClient: boolean;
  canLookup: boolean;
}) {
  const t = useTranslations("sales");
  return (
    <OpportunityScreen
      {...screen}
      newClient={
        canAddClient
          ? ({ opportunityId, version, prospect, onClose }) => (
              <NewClientBuildingDrawer
                onOpenChange={(open) => (open ? undefined : onClose())}
                title={t("newClientTitle")}
                intro={t("newClientIntro")}
                defaults={{
                  legalName: prospect.name ?? "",
                  phone: prospect.phone ?? "",
                  email: prospect.email ?? "",
                }}
                lead={
                  canLookup
                    ? (filler) => (
                        <CompanyPicker
                          filler={filler}
                          search={searchCompaniesForClientAction}
                          details={companyForClientFormAction}
                        />
                      )
                    : undefined
                }
                action={(values) =>
                  qualifyWithNewClientAction({
                    ...(values as Record<string, unknown>),
                    opportunityId,
                    version,
                  })
                }
                success={t("qualifiedNewClient")}
              />
            )
          : undefined
      }
    />
  );
}
