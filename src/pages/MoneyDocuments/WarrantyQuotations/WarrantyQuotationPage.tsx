import { BanIcon, CheckIcon, BadgeCheckIcon, ShieldCheckIcon, PencilIcon, Undo2Icon } from "lucide-react"
import { useParams } from "react-router-dom"
import { useCan } from "@/app/auth"
import { useAddressCountry } from "@/app/countries"
import { ConfirmButton } from "@/components/ConfirmButton"
import { DetailSkeleton } from "@/components/DetailCard"
import { ReasonButton } from "@/components/ReasonButton"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, PdfButtons, TopBarButton } from "@/components/TopBarButton"
import { isCancelled } from "@/pages/MoneyDocuments/Quotations/types"
import { QuotationSheet } from "@/pages/MoneyDocuments/RepairQuotations/QuotationSheet"
import { isConfirmed, isEditable, isFree, liveInvoiceNumber } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { allows } from "@/pages/Troubleshoots/types"
import {
  useCancelWarrantyQuotation,
  useConfirmWarrantyQuotationCredit,
  useConfirmWarrantyQuotationPayment,
  useUndoWarrantyQuotationConfirmation,
  useWarrantyQuotation,
} from "./api"
import { quotedClaim } from "./types"

export function WarrantyQuotationPage() {
  const { id = "" } = useParams()
  const can = useCan()
  const addressCountry = useAddressCountry()
  const { data: quotation, isPending, isError, error } = useWarrantyQuotation(id)
  const confirmPayment = useConfirmWarrantyQuotationPayment()
  const confirmCredit = useConfirmWarrantyQuotationCredit()
  const undoConfirmation = useUndoWarrantyQuotationConfirmation()
  const cancel = useCancelWarrantyQuotation()

  if (isPending || isError) {
    return (
      <div className="mx-auto max-w-6xl">
        <TopBarActions>
          <BackButton to="/warranty-quotations" label="Warranty quotations" />
        </TopBarActions>
        {isPending ? <DetailSkeleton label="Loading warranty quotation" /> : <QueryError error={error} />}
      </div>
    )
  }

  const { status, warrantyClaim: claim, quotationNumber: number } = quotation

  const liveInvoice = liveInvoiceNumber(quotation)

  const free = isFree(quotation)

  const canInvoice = claim && allows("createInvoice", claim.status) && (isConfirmed(status) || (free && isEditable(status)))

  return (
    <div className="space-y-5">
      <TopBarActions>
        <BackButton to="/warranty-quotations" label="Warranty quotations" />
        {canInvoice && can("WARRANTY_INVOICES.CREATE") && (
          <TopBarButton tone="main" to={`/warranty-invoices/create?troubleshootId=${claim.id}`} icon={ShieldCheckIcon} label="Create warranty invoice" />
        )}
        {isEditable(status) && !free && claim && can("WARRANTY_QUOTATIONS.CONFIRM_PAYMENT") && (
          <ConfirmButton
            icon={CheckIcon}
            label="Confirm payment"
            primary
            title={`Confirm payment for ${number}?`}
            description="Records that the customer has paid this quotation. Its invoice is made from it, already confirmed. It can't be edited after this unless the confirmation is undone."
            pending={confirmPayment.isPending}
            onConfirm={(close) => confirmPayment.mutate(quotation.id, { onSuccess: close })}
          />
        )}
        {isEditable(status) && !free && claim && can("WARRANTY_QUOTATIONS.CONFIRM_CREDIT") && (
          <ConfirmButton
            icon={BadgeCheckIcon}
            label="Confirm credit"
            primary
            title={`Confirm credit for ${number}?`}
            description="Allows this quotation to go ahead on credit. Its invoice is made from it, already confirmed. It can't be edited after this unless the confirmation is undone."
            pending={confirmCredit.isPending}
            onConfirm={(close) => confirmCredit.mutate(quotation.id, { onSuccess: close })}
          />
        )}
        {isConfirmed(status) && can("WARRANTY_QUOTATIONS.UNDO_CONFIRMATION") && (
          <ConfirmButton
            icon={Undo2Icon}
            label="Undo confirmation"
            title={`Undo the ${status === "paymentConfirmed" ? "payment" : "credit"} confirmation?`}
            description={`${number} goes back to Active and can be edited again.`}
            pending={undoConfirmation.isPending}
            onConfirm={(close) => undoConfirmation.mutate(quotation.id, { onSuccess: close })}
          />
        )}
        {!isCancelled(status) &&
          can("WARRANTY_QUOTATIONS.CANCEL") &&
          (liveInvoice ? (
            // The server refuses it too.
            <TopBarButton tone="danger" icon={BanIcon} label="Cancel quotation" disabled title={`Cancel invoice ${liveInvoice} first`} />
          ) : (
            <ReasonButton
              icon={BanIcon}
              label="Cancel quotation"
              title={`Cancel ${number}?`}
              description="It stays in the list as Cancelled and can't be reopened: make a new one instead. Say why it is cancelled."
              destructive
              pending={cancel.isPending}
              onConfirm={(reason, close) => cancel.mutate({ id: quotation.id, reason }, { onSuccess: close })}
            />
          ))}
        {isEditable(status) && claim && can("WARRANTY_QUOTATIONS.EDIT") && (
          <TopBarButton to={`/warranty-quotations/${quotation.id}/edit`} icon={PencilIcon} label="Edit" />
        )}
        {/* A cancelled quotation has no document to send. */}
        {!isCancelled(status) && (
          <PdfButtons
            fileName={`${number} ${quotation.customer.name}.pdf`}
            document={() =>
              import("./WarrantyQuotationDocument").then((module) => (
                <module.WarrantyQuotationDocument quotation={quotation} countryName={addressCountry(quotation.customer.country)} />
              ))
            }
          />
        )}
      </TopBarActions>
      <QuotationSheet
        title="Warranty quotation"
        quotation={quotation}
        job={quotedClaim(quotation)}
        invoicesPath="/warranty-invoices"
      />
    </div>
  )
}
