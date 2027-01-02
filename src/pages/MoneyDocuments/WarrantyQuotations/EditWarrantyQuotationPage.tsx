import { useNavigate, useParams } from "react-router-dom"
import { useSettings } from "@/app/settings"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton } from "@/components/TopBarButton"
import { isEditable } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { dayIn } from "@/pages/MoneyDocuments/WarrantyInvoices/types"
import { useProducts } from "@/pages/Products/api"
import { useUpdateWarrantyQuotation, useWarrantyQuotation } from "./api"
import { WarrantyQuotationForm } from "./CreateWarrantyQuotationPage"

export function EditWarrantyQuotationPage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const { data: settings } = useSettings()
  const quotation = useWarrantyQuotation(id)
  const updateQuotation = useUpdateWarrantyQuotation()
  const products = useProducts()

  const back = { to: `/warranty-quotations/${id}`, label: "Warranty quotation" }

  const saved = quotation.data

  const claim = saved?.warrantyClaim

  if (!saved || !claim || !isEditable(saved.status)) {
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
            {claim ? "Only an active or expired quotation can be edited: undo its confirmation first." : "This old quotation names no troubleshoot, so it can't be edited."}
          </p>
        )}
      </div>
    )
  }

  return (
    <WarrantyQuotationForm
      title={`Edit quotation ${saved.quotationNumber}`}
      submitLabel="Save changes"
      back={back}
      pending={updateQuotation.isPending}
      quotationNumber={saved.quotationNumber}
      isEdit
      claim={{
        troubleshootNumber: claim.troubleshootNumber,
        isNonGp: claim.isNonGp,
        // A GP claim's customer is fixed; a non-GP claim's was picked and can be changed.
        customer: claim.isNonGp ? null : saved.customer,
        typedCustomer: claim.isNonGp ? { name: claim.customerName, phone: null, email: null } : null,
        model: claim.model,
        serialNumber: claim.serialNumber,
        oldInvoiceNumber: claim.oldInvoiceNumber,
        soldOn: claim.oldInvoiceFinalizedAt && dayIn(claim.oldInvoiceFinalizedAt, settings?.timezone),
      }}
      initial={{
        customerId: saved.customerId,
        quotationDate: saved.quotationDate,
        paymentTerms: saved.paymentTerms ?? "",
        expires: saved.validUntil !== null,
        validUntil: saved.validUntil ?? "",
        notes: saved.notes ?? "",
        terms: saved.terms ?? "",
        fee: saved.serviceCharge === null ? "" : saved.serviceCharge.toFixed(2),
        // A 0 rate means the VAT was left off; no fee keeps the default (added) for a fee typed now.
        addVat: saved.serviceTaxRate !== 0,
        lines: saved.items.map((item) => ({
          productId: item.productId,
          sku: item.product.sku,
          title: item.description,
          quantity: String(item.quantity),
          soldInFractions: products.data?.find((product) => product.id === item.productId)?.soldInFractions ?? true,
        })),
      }}
      onSubmit={({ lines, fee, addVat, ...fields }, changed) =>
        updateQuotation.mutate(
          { id: saved.id, ...fields, ...(changed.lines && { lines }), ...(changed.fee && { fee, addVat }) },
          { onSuccess: () => navigate(back.to, { replace: true }) },
        )
      }
    />
  )
}
