import { liveList } from "@/app/liveList"
import { madeSinceWindow } from "@/lib/listParams"
import { fetchRecentRepairQuotations, fetchRepairQuotationsByIds } from "./api"
import type { RepairQuotationSummary } from "./types"

// The repair quotations list, kept live by `repairQuotation` events (app/liveList.ts).
export const liveRepairQuotations = liveList<RepairQuotationSummary>({
  key: "repair-quotations",
  event: "repairQuotation",
  fetchByIds: fetchRepairQuotationsByIds,
  fetchRecent: fetchRecentRepairQuotations,
  // Advanced search's results and how many there are.
  alsoRefresh: [
    ["repair-quotations", "search"],
    ["repair-quotations", "count"],
  ],
  inList: madeSinceWindow,
})
