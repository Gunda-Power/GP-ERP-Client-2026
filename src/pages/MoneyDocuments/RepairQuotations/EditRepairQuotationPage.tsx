import { useNavigate, useParams } from "react-router-dom"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton } from "@/components/TopBarButton"
import { useRepairQuotation, useUpdateRepairQuotation } from "./api"
import { RepairQuotationForm } from "./CreateRepairQuotationPage"
import { isEditable } from "./types"

export function EditRepairQuotationPage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const quotation = useRepairQuotation(id)
  const updateQuotation = useUpdateRepairQuotation()

  const back = { to: `/repair-quotations/${id}`, label: "Repair quotation" }

  const saved = quotation.data

  const repair = saved?.repair

  if (!saved || !repair || !isEditable(saved.status)) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        {quotation.isPending ? (
          <PageLoader />
        ) : quotation.isError ? (
          <QueryError error={quotation.error} />
        ) : (
          // The server refuses the edit too; say why instead of showing a form that can't be saved.
          <p className="text-sm text-muted-foreground">
            {repair ? "Only an active or expired quotation can be edited: undo its confirmation first." : "This old quotation names no repair, so it can't be edited."}
          </p>
        )}
      </div>
    )
  }

  const note = repair.repairReceivedNote

  return (
    <RepairQuotationForm
      title={`Edit quotation ${saved.quotationNumber}`}
      submitLabel="Save changes"
      back={back}
      pending={updateQuotation.isPending}
      quotationNumber={saved.quotationNumber}
      isEdit
      partsChanged={saved.partsChanged}
      job={{
        repairNumber: repair.repairNumber,
        repairReceivedNoteNumber: note.repairReceivedNoteNumber,
        isNonGp: note.isNonGp,
        typedCustomer: note.isNonGp ? { name: note.customerName, phone: note.customerPhone } : null,
        items: note.items,
      }}
      chargeIsOpen={repair.serviceCharge === null}
      initial={{
        customerId: saved.customerId,
        quotationDate: saved.quotationDate,
        paymentTerms: saved.paymentTerms ?? "",
        expires: saved.validUntil !== null,
        validUntil: saved.validUntil ?? "",
        notes: saved.notes ?? "",
        terms: saved.terms ?? "",
        serviceCharge: (saved.serviceCharge ?? 0).toFixed(2),
        // The parts as they are on the repair now: one already quoted keeps its price, a new one starts at its product's.
        lines: repair.parts.map((part) => ({
          productId: part.productId,
          sku: part.product.sku,
          title: part.product.title,
          quantity: part.quantity,
          unitPrice: (saved.items.find((item) => item.productId === part.productId)?.unitPrice ?? part.product.price).toFixed(2),
        })),
      }}
      onSubmit={({ prices, serviceCharge, ...fields }, priced) =>
        updateQuotation.mutate(
          { id: saved.id, ...fields, ...(priced && { prices, serviceCharge }) },
          { onSuccess: () => navigate(back.to, { replace: true }) },
        )
      }
    />
  )
}
