import type { Approval } from "@/pages/InternalRequisitions/types"
import type { InvoiceSerialPick } from "@/pages/MoneyDocuments/Invoices/types"
import type { DocumentCustomer } from "@/pages/MoneyDocuments/Quotations/types"
import type { CreditFigures } from "@/pages/MoneyDocuments/creditAmounts"
import { toCents } from "@/pages/MoneyDocuments/preview"

// Mirrors CreditNoteStatus in GP-ERP-Server/prisma/schema.prisma. Saving makes it pending (or approved at once when
// Admin → Approvals turns approval off). Approving puts returned goods in stock and takes the note off the sales; an
// approved one never changes. Editing a rejected one submits it again.
// The rules and why: GP-ERP-Server/docs/decisions/credit-notes.md.
export type CreditNoteStatus = "pending" | "approved" | "rejected" | "cancelled"

export const statusLabels: Record<CreditNoteStatus, string> = {
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
}

export const isEditable = (note: Pick<CreditNoteSummary, "status" | "isImported">) =>
  !note.isImported && (note.status === "pending" || note.status === "rejected")

// goodsReturn: goods come back into a warehouse. amountOnly: a price correction, nothing moves.
export type CreditNoteType = "goodsReturn" | "amountOnly"

export const typeLabels: Record<CreditNoteType, string> = { goodsReturn: "Goods returned", amountOnly: "Amount only" }

interface Person {
  id: string
  name: string
}

export interface CreditNoteSummary {
  id: number
  // "CN26DEC01000001"; imported ones keep "GPTCN-1".
  creditNoteNumber: string
  type: CreditNoteType
  status: CreditNoteStatus
  invoiceId: number
  invoice: { id: number; invoiceNumber: string | null; draftNumber: string }
  customerId: string
  customer: Person & { code: string }
  // Where the goods come back; null on an amount only and on an imported one.
  warehouseId: number | null
  // null on an imported one.
  reason: string | null
  subtotal: number
  discountTotal: number
  taxTotal: number
  grandTotal: number
  approvedBy: string | null
  // The printed date, and the day the reports count it.
  approvedAt: string | null
  cancelReason: string | null
  cancelledBy: string | null
  cancelledAt: string | null
  // From the old system: read only.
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

export interface CreditNoteItem {
  id: number
  lineNo: number
  // null for the invoice's service charge, or an imported line whose product isn't on the invoice.
  invoiceItemId: number | null
  isServiceCharge: boolean
  productId: string | null
  product: { sku: string; title: string; description: string | null; category: { name: string }; imageUrl: string | null } | null
  description: string
  // Units returned; 0 on an amount only.
  quantity: number
  // The invoice line's, to read: the amounts are shares of the invoice's.
  unitPrice: number
  taxRate: number
  subtotal: number
  discountAmount: number
  taxAmount: number
  lineTotal: number
  serialItems: { serialItem: Omit<InvoiceSerialPick["serialItem"], "warehouseId"> }[]
}

export interface CreditNote extends Omit<CreditNoteSummary, "customer" | "invoice"> {
  invoice: CreditNoteSummary["invoice"] & { finalizedAt: string | null; grandTotal: number; isImported: boolean }
  customer: DocumentCustomer
  items: CreditNoteItem[]
  approver: Person | null
  canceller: Person | null
  // Oldest first.
  approvals: Approval[]
}

export const invoiceNumberOf = (note: Pick<CreditNoteSummary, "invoice">) => note.invoice.invoiceNumber ?? note.invoice.draftNumber

// ─── What an invoice still has to credit (GET /credit-notes/creditable): the form's choices ───

export interface CreditableFigures {
  quantity: number
  subtotal: number
  discountAmount: number
  taxAmount: number
  lineTotal: number
}

export interface CreditableUnit {
  id: number
  serialNumber: string
  // Why it can't come back; null when it can.
  problem: string | null
}

export interface CreditableLine {
  // null: the invoice's service charge, which has no goods.
  invoiceItemId: number | null
  productId: string | null
  product: { sku: string; title: string; imageUrl: string | null } | null
  description: string
  // VAT percent, as charged.
  taxRate: number
  charged: CreditableFigures
  left: CreditableFigures
  // Units of the product that can come back without a serial number; the rest must be picked from `units`.
  withoutSerial: number
  units: CreditableUnit[]
}

export interface CreditableInvoice {
  id: number
  invoiceNumber: string
  finalizedAt: string | null
  customer: Person & { code: string }
  grandTotal: number
  // What the whole invoice can still be credited.
  left: number
  // Why goods can't be returned on it; null when they can.
  goodsReturnProblem: string | null
  lines: CreditableLine[]
}

/** What is left of a line, as creditAmounts.ts takes it. */
export const leftFigures = ({ left }: CreditableLine): CreditFigures => ({
  // Hundredths of a unit, as cents are of a rupee.
  quantity: toCents(left.quantity),
  subtotal: toCents(left.subtotal),
  discount: toCents(left.discountAmount),
  vat: toCents(left.taxAmount),
  total: toCents(left.lineTotal),
})

// ─── Saving ───

export type CreditNoteFields =
  | {
      type: "goodsReturn"
      warehouseId: number
      reason: string
      items: { invoiceItemId: number; quantity: number; serialItemIds: number[] }[]
      // Not saved: the total the form showed. The server saves only if its own is the same, to the cent.
      expectedGrandTotal: number
    }
  | {
      type: "amountOnly"
      reason: string
      // amount: VAT included.
      items: { invoiceItemId: number | null; amount: number }[]
      expectedGrandTotal: number
    }

export type NewCreditNote = CreditNoteFields & { invoiceId: number }
// Every field is sent: the lines and the type depend on each other.
export type CreditNoteUpdate = CreditNoteFields & { id: number }
