import { BanIcon, CheckIcon, BadgeCheckIcon, ReceiptIcon, PencilIcon, Undo2Icon } from "lucide-react"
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
import { ConfirmAction } from "@/pages/MoneyDocuments/RepairInvoices/ConfirmAction"
import { canInvoice } from "@/pages/Repairs/types"
import {
  useCancelRepairQuotation,
  useConfirmRepairQuotationCredit,
  useConfirmRepairQuotationPayment,
  useRepairQuotation,
  useUndoRepairQuotationConfirmation,
} from "./api"
import { QuotationSheet } from "./QuotationSheet"
import { isConfirmed, isEditable, isFree, liveInvoiceNumber, quotedRepair } from "./types"

export function RepairQuotationPage() {
  const { id = "" } = useParams()
  const can = useCan()
  const addressCountry = useAddressCountry()
  const { data: quotation, isPending, isError, error } = useRepairQuotation(id)
  const confirmPayment = useConfirmRepairQuotationPayment()
  const confirmCredit = useConfirmRepairQuotationCredit()
  const undoConfirmation = useUndoRepairQuotationConfirmation()
  const cancel = useCancelRepairQuotation()

  if (isPending || isError) {
    return (
      <div className="mx-auto max-w-6xl">
        <TopBarActions>
          <BackButton to="/repair-quotations" label="Repair quotations" />
        </TopBarActions>
        {isPending ? <DetailSkeleton label="Loading repair quotation" /> : <QueryError error={error} />}
      </div>
    )
  }

  const { status, repair, partsChanged, quotationNumber: number } = quotation

  const liveInvoice = liveInvoiceNumber(quotation)

  const confirmBlocker = partsChanged ? "The repair's spare parts changed: update the quotation first (Edit)." : null

  const free = isFree(quotation)

  // Why its invoice can't be made yet, or null (the server refuses it too).
  const invoiceBlocker = partsChanged
    ? `The repair's spare parts changed: ${isConfirmed(status) ? "undo the confirmation and " : ""}update the quotation first.`
    : repair && !canInvoice(repair.status)
      ? `Complete repair ${repair.repairNumber} first: a repair is invoiced once it is completed.`
      : null

  return (
    <div className="space-y-5">
      <TopBarActions>
        <BackButton to="/repair-quotations" label="Repair quotations" />
        {(isConfirmed(status) || (free && isEditable(status))) &&
          repair &&
          can("REPAIR_INVOICES.CREATE") &&
          (invoiceBlocker ? (
            <TopBarButton tone="main" icon={ReceiptIcon} label="Create invoice" disabled title={invoiceBlocker} />
          ) : (
            <TopBarButton tone="main" to={`/repair-invoices/create?repairId=${repair.id}`} icon={ReceiptIcon} label="Create invoice" />
          ))}
        {isEditable(status) && !free && repair && can("REPAIR_QUOTATIONS.CONFIRM_PAYMENT") && (
          <ConfirmAction
            icon={CheckIcon}
            label="Confirm payment"
            // The server refuses it too.
            blocker={confirmBlocker}
            title={`Confirm payment for ${number}?`}
            description="Records that the customer has paid this quotation. Its invoice is made from it, already confirmed. It can't be edited after this unless the confirmation is undone."
            pending={confirmPayment.isPending}
            onConfirm={(close) => confirmPayment.mutate(quotation.id, { onSuccess: close })}
          />
        )}
        {isEditable(status) && !free && repair && can("REPAIR_QUOTATIONS.CONFIRM_CREDIT") && (
          <ConfirmAction
            icon={BadgeCheckIcon}
            label="Confirm credit"
            blocker={confirmBlocker}
            title={`Confirm credit for ${number}?`}
            description="Allows this quotation to go ahead on credit. Its invoice is made from it, already confirmed. It can't be edited after this unless the confirmation is undone."
            pending={confirmCredit.isPending}
            onConfirm={(close) => confirmCredit.mutate(quotation.id, { onSuccess: close })}
          />
        )}
        {isConfirmed(status) && can("REPAIR_QUOTATIONS.UNDO_CONFIRMATION") && (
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
          can("REPAIR_QUOTATIONS.CANCEL") &&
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
        {isEditable(status) && repair && can("REPAIR_QUOTATIONS.EDIT") && (
          <TopBarButton to={`/repair-quotations/${quotation.id}/edit`} icon={PencilIcon} label="Edit" />
        )}
        {/* A cancelled quotation has no document to send. */}
        {!isCancelled(status) && (
          <PdfButtons
            fileName={`${number} ${quotation.customer.name}.pdf`}
            document={() =>
              import("./RepairQuotationDocument").then((module) => (
                <module.RepairQuotationDocument quotation={quotation} countryName={addressCountry(quotation.customer.country)} />
              ))
            }
          />
        )}
      </TopBarActions>
      <QuotationSheet
        title="Repair quotation"
        quotation={quotation}
        job={quotedRepair(quotation)}
        invoicesPath="/repair-invoices"
        notice={
          partsChanged && (
            <p className="rounded-md border border-chart-3/40 bg-chart-3/10 px-3 py-2 text-sm">
              <span className="font-medium text-chart-3">The repair&apos;s spare parts changed after this was quoted. </span>
              {isConfirmed(status) ? "Undo the confirmation, then open Edit and save to quote them as they are now." : "Open Edit and save to quote them as they are now."}
            </p>
          )
        }
      />
    </div>
  )
}
