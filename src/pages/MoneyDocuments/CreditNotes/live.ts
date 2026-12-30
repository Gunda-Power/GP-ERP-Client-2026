import { liveList } from "@/app/liveList"
import { madeSinceWindow } from "@/lib/listParams"
import { fetchCreditNotesByIds, fetchRecentCreditNotes } from "./api"
import type { CreditNoteSummary } from "./types"

// The credit notes list, kept live by `creditNote` events (app/liveList.ts).
export const liveCreditNotes = liveList<CreditNoteSummary>({
  key: "credit-notes",
  event: "creditNote",
  fetchByIds: fetchCreditNotesByIds,
  fetchRecent: fetchRecentCreditNotes,
  // An open form's limits, the invoice's credit notes and what is left, Advanced search's results and how many there are.
  alsoRefresh: [
    ["credit-notes", "creditable"],
    ["invoices", "detail"],
    ["credit-notes", "search"],
    ["credit-notes", "count"],
  ],
  // An older one waiting for approval joins too, as the server's window holds it.
  inList: (row) => madeSinceWindow(row) || row.status === "pending",
})
