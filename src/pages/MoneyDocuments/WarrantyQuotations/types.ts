import type { AfterSalesQuotationDetail, AfterSalesQuotationSummary, QuotedJob } from "@/pages/MoneyDocuments/RepairQuotations/types"
import type { PaymentTerms } from "@/pages/MoneyDocuments/Quotations/types"
import type { WarrantyClaimSummary } from "@/pages/MoneyDocuments/WarrantyInvoices/types"

// A warranty quotation (GP-ERP-Server/docs/plans/after-sales-quotations.md) says what a claim's replacement will cost
// before its invoice: the replacement products at 0.00 and the claim's fee, if any. The warranty each new unit gets is
// chosen on the invoice. A claim has at most one open quotation, and its invoice is made from it: once its payment or
// credit is confirmed, or at once when it is 0.00. A claim can also be invoiced without one. Statuses and what it shares
// with a repair's quotation are in ../RepairQuotations/types.ts.
export interface WarrantyQuotationSummary extends AfterSalesQuotationSummary {
  // null only on an imported one that names no claim: it can only be read and cancelled.
  warrantyClaimId: number | null
  warrantyClaim: WarrantyClaimSummary | null
}

export interface WarrantyQuotation extends Omit<WarrantyQuotationSummary, "customer" | "warrantyClaim">, AfterSalesQuotationDetail {
  warrantyClaim:
    | (WarrantyClaimSummary & {
        // The claim's own, without VAT.
        fee: number | null
        // The invoice the faulty unit was sold on, and when.
        oldInvoiceNumber: string | null
        oldInvoiceFinalizedAt: string | null
      })
    | null
}

export interface QuotedReplacement {
  productId: string
  quantity: number
}

export interface WarrantyQuotationFields {
  // A GP claim's is its own customer (the server refuses another); a non-GP claim's is picked.
  customerId: string
  quotationDate: string
  validUntil: string | null
  // Left out: Cash on Delivery on create, unchanged on edit.
  paymentTerms?: PaymentTerms
  notes: string | null
  terms: string | null
  // Without VAT; null: no fee. Changing it or its VAT needs WARRANTY_QUOTATIONS.CHANGE_FEE.
  fee: number | null
  // VAT at the settings' rate on the fee; false for e.g. a delivery charge.
  addVat: boolean
  // Each product once. Sending them replaces every line.
  lines: QuotedReplacement[]
}

export interface NewWarrantyQuotation extends WarrantyQuotationFields {
  // A troubleshoot confirmed for replacement (emailed or not) without an open quotation or a live warranty invoice.
  troubleshootId: number
}

export type WarrantyQuotationUpdate = Partial<WarrantyQuotationFields> & { id: number }

// What the page shows of the claim.
export function quotedClaim({ warrantyClaim: claim }: WarrantyQuotation): QuotedJob {
  return {
    references: claim
      ? [{ label: "Troubleshoot No.", number: claim.troubleshootNumber, to: `/troubleshoots/${claim.id}`, permission: "TROUBLESHOOTS.VIEW" }]
      : [],
    unitsHeading: "Faulty Unit to Replace",
    units: claim ? [{ model: claim.model, serialNumber: claim.serialNumber }] : [],
    details: claim?.oldInvoiceNumber ? [["Original Invoice", claim.oldInvoiceNumber]] : [],
    chargeLabel: "Warranty Fee",
  }
}
