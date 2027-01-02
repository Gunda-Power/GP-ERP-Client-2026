import type { PermissionKey } from "@/app/auth"
import { invoiceNumberOf, isCancelled as isInvoiceCancelled, type InvoiceStatus } from "@/pages/MoneyDocuments/Invoices/types"
import type { DocumentCustomer, PaymentTerms, QuotationItem, QuotationStatus } from "@/pages/MoneyDocuments/Quotations/types"
import type { ReceivedItem, RepairInvoiceRepair } from "@/pages/MoneyDocuments/RepairInvoices/types"

// A repair quotation (GP-ERP-Server/docs/plans/after-sales-quotations.md) is the price of a repair before its invoice:
// one line per spare part (no discounts) and the service charge, VAT on both, worked out as the repair invoice's. A
// repair has at most one open (active, expired or confirmed) quotation; its invoice is made from it once its payment or
// credit is confirmed, with the same customer and amounts. A repair can also be invoiced without one. Statuses are the
// sales quotation's (pages/Quotations/types.ts), but it is never deleted, restored or reopened: cancel it and make a new
// one. What it shares with a warranty claim's quotation (../WarrantyQuotations) is here.
interface Person {
  id: string
  name: string
}

// What a repair's and a warranty claim's quotation both have in a list row.
export interface AfterSalesQuotationSummary {
  id: number
  // "QT26DEC01000003"
  quotationNumber: string
  status: QuotationStatus
  customerId: string
  customer: { id: string; code: string; name: string }
  // "2026-12-29"
  quotationDate: string
  validUntil: string | null
  paymentTerms: PaymentTerms | null
  // The lines' subtotals plus the charge, without VAT.
  subtotal: number
  // Always 0, except on imported ones.
  discountTotal: number
  taxTotal: number
  grandTotal: number
  // Without VAT: a repair's service charge, a warranty claim's fee (null: no fee).
  serviceCharge: number | null
  // VAT percent on it; 0 when no VAT is added to a warranty fee.
  serviceTaxRate: number | null
  // notes are internal; terms are for the customer.
  notes: string | null
  terms: string | null
  // Who confirmed its payment or credit; kept when cancelled, cleared when undone.
  confirmedById: string | null
  confirmedBy: Person | null
  confirmedAt: string | null
  // The server's reason when expired.
  cancelReason: string | null
  cancelledBy: string | null
  cancelledAt: string | null
  // From the old system.
  isImported: boolean
  // The branch of the user who made it (useBranchName in pages/Admin/api.ts).
  branchId: number
  createdBy: string | null
  creator: Person | null
  createdAt: string
  modifiedBy: string | null
  modifiedAt: string | null
  isDeleted: boolean
}

// What both have besides on their own page.
export interface AfterSalesQuotationDetail {
  customer: DocumentCustomer
  items: QuotationItem[]
  canceller: Person | null
  // The invoices made from it, newest first; at most one isn't cancelled.
  invoices: { id: number; draftNumber: string; invoiceNumber: string | null; status: InvoiceStatus }[]
}

export interface RepairQuotationSummary extends AfterSalesQuotationSummary {
  // null only on an imported one that names no repair: it can only be read and cancelled.
  repairId: number | null
  repair: RepairInvoiceRepair | null
}

export interface RepairQuotation extends Omit<RepairQuotationSummary, "customer" | "repair">, AfterSalesQuotationDetail {
  // The repair's spare parts are no longer the ones quoted: it can't be confirmed or invoiced until it is updated (Edit).
  partsChanged: boolean
  repair:
    | (Omit<RepairInvoiceRepair, "repairReceivedNote"> & {
        reportDate: string
        technician: Person
        errorDescription: string | null
        repairTypes: string[]
        // The repair's own; null until it is entered.
        serviceCharge: number | null
        // Its spare parts now: what editing the quotation puts on it.
        parts: { productId: string; quantity: number; product: { sku: string; title: string; price: number } }[]
        repairReceivedNote: Omit<RepairInvoiceRepair["repairReceivedNote"], "items"> & {
          items: ReceivedItem[]
          receivedAt: string
          customerPhone: string | null
          // A GP item brought in by someone who isn't the customer.
          requesterName: string | null
        }
      })
    | null
}

export interface RepairQuotationFields {
  customerId: string
  quotationDate: string
  validUntil: string | null
  // Left out: Cash on Delivery on create, unchanged on edit.
  paymentTerms?: PaymentTerms
  notes: string | null
  terms: string | null
  // Without VAT. Left out, it keeps its own (on create: the repair's). Changing it needs REPAIR_QUOTATIONS.CHANGE_PRICES,
  // except while the repair has none.
  serviceCharge?: number
  // A spare part's price without VAT; a part left out keeps its price (on create, or a new part: its product's). Changing
  // one needs REPAIR_QUOTATIONS.CHANGE_PRICES. Sending them, even none, reads the lines from the repair again.
  prices?: { productId: string; unitPrice: number }[]
}

export interface NewRepairQuotation extends RepairQuotationFields {
  // A repair in progress or completed, without an open quotation or a live invoice.
  repairId: number
}

export type RepairQuotationUpdate = Partial<RepairQuotationFields> & { id: number }

// A repair's or troubleshoot's quotation, as its page lists them.
export interface JobQuotation {
  id: number
  quotationNumber: string
  status: QuotationStatus
  grandTotal: number
}

// Expired is only a mark: it is edited, confirmed and cancelled like an active one.
export const isEditable = (status: QuotationStatus) => status === "active" || status === "expired"

export const isConfirmed = (status: QuotationStatus) => status === "paymentConfirmed" || status === "creditConfirmed"

// Not invoiced or cancelled yet: a repair or claim has at most one, its invoice is made from it, and its job or claim
// can't be cancelled meanwhile (the server refuses all of these too).
export const openQuotationOf = (job: { quotations: JobQuotation[] }) =>
  job.quotations.find((quotation) => isEditable(quotation.status) || isConfirmed(quotation.status))

// Nothing to pay, so nothing to confirm: its invoice is made from it as it is.
export const isFree = ({ grandTotal }: { grandTotal: number }) => grandTotal === 0

// Why its invoice can't be made yet, or null.
export const quotationBlocker = (quotation: JobQuotation) =>
  isConfirmed(quotation.status) || isFree(quotation) ? null : "Confirm the quotation's payment or credit first, or cancel it."

// What the page (QuotationSheet.tsx) shows of the job a quotation is for.
export interface QuotedJob {
  // The documents it is about, each opened with its own permission.
  references: { label: string; number: string; to: string; permission: PermissionKey }[]
  // The heading of the units' table, and the units: the items repaired, or the faulty unit replaced.
  unitsHeading: string
  units: { model: string; serialNumber: string | null }[]
  // e.g. ["Error Description", "No display"].
  details: [string, string][]
  chargeLabel: string
}

export function quotedRepair({ repair }: RepairQuotation): QuotedJob {
  const note = repair?.repairReceivedNote

  return {
    references: [
      ...(repair ? [{ label: "Repair No.", number: repair.repairNumber, to: `/repairs/${repair.id}`, permission: "REPAIRS.VIEW" as const }] : []),
      ...(note
        ? [
            {
              label: "Received Note No.",
              number: note.repairReceivedNoteNumber,
              to: `/repair-received-notes/${note.id}`,
              permission: "REPAIR_RECEIVED_NOTES.VIEW" as const,
            },
          ]
        : []),
    ],
    unitsHeading: "Item to Repair",
    units: note?.items ?? [],
    details: [
      ...(repair?.errorDescription ? ([["Error Description", repair.errorDescription]] satisfies [string, string][]) : []),
      ...(repair && repair.repairTypes.length > 0
        ? ([[repair.repairTypes.length > 1 ? "Types of Repair" : "Type of Repair", repair.repairTypes.join(", ")]] satisfies [string, string][])
        : []),
    ],
    chargeLabel: "Service Charge",
  }
}

// Its invoice that isn't cancelled, by name; while there is one the quotation can't be cancelled.
export function liveInvoiceNumber(quotation: AfterSalesQuotationDetail) {
  const live = quotation.invoices.find((invoice) => !isInvoiceCancelled(invoice.status))

  return live && invoiceNumberOf(live)
}
