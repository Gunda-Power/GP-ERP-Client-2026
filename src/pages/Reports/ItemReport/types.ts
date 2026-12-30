import type { CreditNoteType } from "@/pages/MoneyDocuments/CreditNotes/types"
import type { PaymentMethod } from "@/pages/MoneyDocuments/Invoices/types"

export type InvoiceType = "sales" | "service" | "warranty"

export const invoiceTypeLabels: Record<InvoiceType, string> = { sales: "Sales", service: "Service", warranty: "Warranty" }

export interface ItemReportFilters {
  from: string
  to: string
  branch?: number
  type?: InvoiceType
  customer?: string
  salesManager?: string
  paymentMethod?: PaymentMethod
  product?: string
  category?: string
  minAmount?: string
  maxAmount?: string
}

// One invoice line. Cost is only in the Excel.
export interface ItemReportRow {
  id: number
  invoiceId: number
  invoiceNumber: string
  type: InvoiceType
  finalizedAt: string
  customerName: string
  sku: string
  productName: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

// One line of a credit note approved in the period.
export interface ItemReportCredit {
  id: number
  creditNoteId: number
  creditNoteNumber: string
  type: CreditNoteType
  date: string
  invoiceNumber: string
  customerName: string
  sku: string
  productName: string
  // Units that came back; 0 on an amount only.
  quantity: number
  lineTotal: number
}

interface Sums {
  quantity: number
  subtotal: number
  discount: number
  vat: number
  total: number
}

export interface ItemReport {
  rows: ItemReportRow[]
  totals: Sums & { lines: number }
  creditNotes: { rows: ItemReportCredit[]; totals: Sums & { lines: number } }
  // Sales: totals less creditNotes.totals.
  net: Sums
}
