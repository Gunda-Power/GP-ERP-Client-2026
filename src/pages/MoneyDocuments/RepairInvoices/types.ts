import { company } from "@/app/company"
import { fromCents, toCents } from "@/pages/MoneyDocuments/preview"
import type { InvoiceCustomer, InvoiceItem, InvoiceStatus, PaymentMethod } from "@/pages/MoneyDocuments/Invoices/types"
import type { QuotationStatus } from "@/pages/MoneyDocuments/Quotations/types"
import type { RepairReceivedNoteStatus } from "@/pages/RepairReceivedNotes/types"
import type { RepairStatus } from "@/pages/Repairs/types"

// A repair invoice (docs/plans/after-sales.md, D22) is an invoice for a completed repair: one line per spare part (no
// discounts) and the service charge, VAT on both. It has no sales order or delivery note, and moves no stock (the repair
// already took its parts out). A draft's payment or credit is confirmed (undone back to draft; a free one, 0.00, has nothing
// to confirm), then finalizing it issues the job; cancelling a finalized one brings the repair back to completed. It can be made from the repair's quotation
// (../RepairQuotations): it then has the quotation's customer and amounts, which can't be changed, and starts confirmed
// as the quotation was. Labels and helpers for its status and payment are the invoice's (pages/Invoices/types.ts).
interface Person {
  id: string
  name: string
}

// An item the customer brought in, as the printed documents show it.
export interface ReceivedItem {
  model: string
  serialNumber: string | null
  category: string | null
  // null when it isn't a GP model.
  product: { sku: string } | null
}

// What a repair invoice shows of its repair and the repair's received note.
export interface RepairInvoiceRepair {
  id: number
  // "RP26DEC01000001"
  repairNumber: string
  status: RepairStatus
  repairReceivedNote: {
    id: number
    repairReceivedNoteNumber: string
    status: RepairReceivedNoteStatus
    isNonGp: boolean
    // A non-GP item: the customer typed on the note.
    customerName: string | null
    items: { model: string; serialNumber: string | null }[]
  }
}

export interface RepairInvoiceSummary {
  id: number
  // "IN26DEC01000003-draft", given on create.
  draftNumber: string
  // "IN26DEC01000014", given on finalize. Show invoiceNumberOf(invoice).
  invoiceNumber: string | null
  status: InvoiceStatus
  customerId: string
  customer: { id: string; code: string; name: string }
  repairId: number
  repair: RepairInvoiceRepair
  // The quotation it was made from, if any.
  quotationId: number | null
  quotation: { id: number; quotationNumber: string; status: QuotationStatus } | null
  paymentMethod: PaymentMethod | null
  paymentDetails: string | null
  // "2026-12-08"
  dueDate: string
  // Without VAT.
  serviceCharge: number | null
  serviceTaxRate: number | null
  // The parts' subtotals plus the service charge, without VAT.
  subtotal: number
  // Always 0: repairs have no discounts.
  discountTotal: number
  taxTotal: number
  grandTotal: number
  // Internal, not printed.
  notes: string | null
  // Who confirmed its payment or credit; kept when cancelled, cleared when undone.
  confirmedBy: string | null
  confirmedAt: string | null
  finalizedBy: string | null
  // The invoice date printed on a finalized invoice.
  finalizedAt: string | null
  cancelledBy: string | null
  cancelledAt: string | null
  // The branch of the user who made it (useBranchName in pages/Admin/api.ts).
  branchId: number
  createdBy: string | null
  creator: Person | null
  createdAt: string
  modifiedBy: string | null
  modifiedAt: string | null
  isDeleted: boolean
}

export interface RepairInvoice extends Omit<RepairInvoiceSummary, "customer" | "repair"> {
  customer: InvoiceCustomer
  // One line per spare part of the repair, in its order.
  items: InvoiceItem[]
  repair: Omit<RepairInvoiceRepair, "repairReceivedNote"> & {
    reportDate: string
    technician: Person
    errorDescription: string | null
    repairTypes: string[]
    completedAt: string | null
    repairReceivedNote: Omit<RepairInvoiceRepair["repairReceivedNote"], "items"> & {
      items: ReceivedItem[]
      // The invoice the item was sold on, when known.
      oldInvoiceNumber: string | null
      receivedAt: string
      customerPhone: string | null
      // A GP item brought in by someone who isn't the customer.
      requesterName: string | null
    }
    // The serial units of its parts.
    units: { productId: string; serialNumber: string }[]
  }
  confirmer: Person | null
  finalizer: Person | null
  canceller: Person | null
}

// What can change on a draft.
export interface RepairInvoiceFields {
  customerId: string
  // Null only on a free one (0.00).
  paymentMethod: PaymentMethod | null
  paymentDetails: string | null
  dueDate: string
  notes: string | null
  // Without VAT. Left out, it keeps its own (on create: the repair's). Changing it needs REPAIR_INVOICES.CHANGE_PRICES.
  serviceCharge?: number
  // A spare part's price without VAT; a part left out keeps its price (on create: its product's). Changing one needs
  // REPAIR_INVOICES.CHANGE_PRICES.
  prices?: { productId: string; unitPrice: number }[]
}

export interface NewRepairInvoice extends Partial<RepairInvoiceFields> {
  // A completed repair without a live invoice.
  repairId: number
  // The repair's open quotation: the customer, the prices and the service charge are then its, so they aren't sent.
  quotationId?: number
}

export type RepairInvoiceUpdate = Partial<RepairInvoiceFields> & { id: number }

interface AgreedLine {
  subtotal: number
  tax: number
  total: number
}

// What a quotation agreed, as an invoice made from it shows it: the saved figures, never worked out again. `parts` are in
// the order of the lines.
export interface AgreedAmounts {
  vatRate: number
  parts: AgreedLine[]
  service: AgreedLine
  totals: AgreedLine
}

// From the quotation, or from the invoice once it is saved (the server copies them to the cent).
export function agreedAmounts(
  document: Pick<RepairInvoiceSummary, "serviceCharge" | "serviceTaxRate" | "subtotal" | "discountTotal" | "taxTotal" | "grandTotal"> & {
    items: Pick<InvoiceItem, "subtotal" | "discountAmount" | "taxAmount" | "lineTotal" | "taxRate">[]
  },
): AgreedAmounts {
  const charge = document.serviceCharge ?? 0
  // The charge's VAT isn't kept on its own: it is what the lines' VAT leaves of the total.
  const chargeTax = document.items.reduce((left, item) => left - toCents(item.taxAmount), toCents(document.taxTotal))

  return {
    vatRate: document.serviceTaxRate ?? document.items[0]?.taxRate ?? 0,
    parts: document.items.map((item) => ({
      subtotal: fromCents(toCents(item.subtotal) - toCents(item.discountAmount)),
      tax: item.taxAmount,
      total: item.lineTotal,
    })),
    service: { subtotal: charge, tax: fromCents(chargeTax), total: fromCents(toCents(charge) + chargeTax) },
    totals: { subtotal: fromCents(toCents(document.subtotal) - toCents(document.discountTotal)), tax: document.taxTotal, total: document.grandTotal },
  }
}

// The company's details (app/company.ts) as the printed invoices (../Invoices/InvoiceDocument.tsx) and the pages lay them out.
export const supplier = {
  tin: company.tin,
  name: company.legalName,
  address: `No.${company.street}, ${company.city}, ${company.country}`,
  tel: company.phones,
  email: company.email,
  placeOfSupply: company.placeOfSupply,
}

export const ssclNote = company.priceTaxNote

const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
const teens = ["Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

// The old numberToWords (international format).
function numberToWords(num: number): string {
  if (num === 0) return "Zero"
  if (num < 10) return ones[num]
  if (num < 20) return teens[num - 10]
  if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 !== 0 ? " " + ones[num % 10] : "")
  if (num < 1000) return ones[Math.floor(num / 100)] + " Hundred" + (num % 100 !== 0 ? " " + numberToWords(num % 100) : "")
  if (num < 1000000) {
    return numberToWords(Math.floor(num / 1000)) + " Thousand" + (num % 1000 !== 0 ? " " + numberToWords(num % 1000) : "")
  }
  if (num < 1000000000) {
    return numberToWords(Math.floor(num / 1000000)) + " Million" + (num % 1000000 !== 0 ? " " + numberToWords(num % 1000000) : "")
  }
  return (
    numberToWords(Math.floor(num / 1000000000)) +
    " Billion" +
    (num % 1000000000 !== 0 ? " " + numberToWords(num % 1000000000) : "")
  )
}

export function amountInWords(amount: number) {
  let rupees = Math.floor(amount)
  let cents = Math.round((amount - rupees) * 100)
  if (cents >= 100) {
    rupees += 1
    cents = 0
  }
  return cents > 0 ? `${numberToWords(rupees)} Rupees and ${numberToWords(cents)} Cents Only` : `${numberToWords(rupees)} Rupees Only`
}
