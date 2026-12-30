import { QuotationPaper } from "@/pages/MoneyDocuments/RepairQuotations/QuotationPaper"
import { quotedClaim, type WarrantyQuotation } from "./types"

// countryName: the customer's country, by name (the PDF renders outside the app's data hooks).
export function WarrantyQuotationDocument({ quotation, countryName }: { quotation: WarrantyQuotation; countryName: string }) {
  return <QuotationPaper quotation={quotation} job={quotedClaim(quotation)} countryName={countryName} />
}
