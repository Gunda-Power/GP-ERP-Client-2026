import { InvoiceFrame, InvoiceLines, InvoiceSums } from "@/pages/MoneyDocuments/Invoices/InvoiceDocument"
import { collectionMethodLabels, type WarrantyInvoice } from "./types"

// The printed warranty invoice, an exact copy of the old system's (invoicePDFGenerator.js, invoiceType "Warranty"): the
// tax invoice with what the claim is about and the collection method in place of the payment. The old one couldn't have a
// fee: only when there is one, it prints as the last line.
interface WarrantyInvoiceDocumentProps {
  invoice: WarrantyInvoice
  // "12/29/2026": the day it was finalized (a draft: made), in the company timezone.
  invoiceDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function WarrantyInvoiceDocument({ invoice, invoiceDate, countryName }: WarrantyInvoiceDocumentProps) {
  const { items, warrantyClaim: claim } = invoice

  // The fee's rate (0 when its VAT was left off); without a fee, the lines' (they add nothing).
  const vatRate = invoice.serviceTaxRate ?? items[0]?.taxRate ?? 0

  return (
    <InvoiceFrame
      invoice={invoice}
      invoiceDate={invoiceDate}
      references={[
        "* Invoice Type: Warranty",
        `* Troubleshooting Ref.: ${claim.troubleshootNumber}`,
        claim.serialNumber && `* Old S/N: ${claim.serialNumber}`,
        invoice.oldInvoiceNumber && `* Old Invoice No.: ${invoice.oldInvoiceNumber}`,
      ]}
      countryName={countryName}
      collectionMethod={invoice.collectionMethod ? collectionMethodLabels[invoice.collectionMethod] : ""}
      serialPicks={invoice.serialPicks}
    >
      <InvoiceLines
        items={items}
        isWarranty
        charge={invoice.serviceCharge === null ? undefined : { label: "Warranty Fee", amount: invoice.serviceCharge }}
      />
      <InvoiceSums invoice={invoice} vatRate={String(vatRate)} />
    </InvoiceFrame>
  )
}
