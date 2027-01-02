import { QuotationPaper } from "./QuotationPaper"
import type { RepairQuotation } from "./types"

// countryName: the customer's country, by name (the PDF renders outside the app's data hooks).
export function RepairQuotationDocument({ quotation, countryName }: { quotation: RepairQuotation; countryName: string }) {
  return <QuotationPaper quotation={quotation} receivedItems={quotation.repair?.repairReceivedNote.items ?? []} countryName={countryName} />
}
