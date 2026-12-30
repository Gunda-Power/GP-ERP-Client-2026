import { liveList } from "@/app/liveList"
import { madeSinceWindow } from "@/lib/listParams"
import { fetchRecentWarrantyQuotations, fetchWarrantyQuotationsByIds } from "./api"
import type { WarrantyQuotationSummary } from "./types"

// The warranty quotations list, kept live by `warrantyQuotation` events (app/liveList.ts).
export const liveWarrantyQuotations = liveList<WarrantyQuotationSummary>({
  key: "warranty-quotations",
  event: "warrantyQuotation",
  fetchByIds: fetchWarrantyQuotationsByIds,
  fetchRecent: fetchRecentWarrantyQuotations,
  // Advanced search's results and how many there are.
  alsoRefresh: [
    ["warranty-quotations", "search"],
    ["warranty-quotations", "count"],
  ],
  inList: madeSinceWindow,
})
