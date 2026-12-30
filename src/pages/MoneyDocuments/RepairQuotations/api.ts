import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { mergeRows } from "@/app/liveList"
import { fetchAll, http } from "@/lib/http"
import { listSince, madeSinceWindow } from "@/lib/listParams"
import type { NewRepairQuotation, RepairQuotation, RepairQuotationSummary, RepairQuotationUpdate } from "./types"

// The list's window: the repair quotations made in the last 3 months and every older one still open, so the grid can
// search, sort and page them in the browser. Older ones are found with searchRepairQuotations.
export function fetchRepairQuotations(): Promise<RepairQuotationSummary[]> {
  return fetchAll<RepairQuotationSummary>("/repair-quotations", { since: listSince })
}

export async function fetchRepairQuotation(id: string): Promise<RepairQuotation> {
  const { data } = await http.get<RepairQuotation>(`/repair-quotations/${id}`)

  return data
}

// For a repair in progress or completed: one line per spare part and the service charge (both default to the repair's).
export async function createRepairQuotation(body: NewRepairQuotation, requestKey: string): Promise<RepairQuotation> {
  const { data } = await http.post<RepairQuotation>("/repair-quotations", body, { headers: { "Idempotency-Key": requestKey } })

  return data
}

// Active and expired ones only.
export async function updateRepairQuotation({ id, ...changes }: RepairQuotationUpdate): Promise<RepairQuotation> {
  const { data } = await http.patch<RepairQuotation>(`/repair-quotations/${id}`, changes)

  return data
}

// Refused while the repair's spare parts aren't the ones quoted (partsChanged).
export async function confirmRepairQuotationPayment(id: number): Promise<RepairQuotation> {
  const { data } = await http.post<RepairQuotation>(`/repair-quotations/${id}/confirm-payment`)

  return data
}

export async function confirmRepairQuotationCredit(id: number): Promise<RepairQuotation> {
  const { data } = await http.post<RepairQuotation>(`/repair-quotations/${id}/confirm-credit`)

  return data
}

// Back to active, so it can be edited.
export async function undoRepairQuotationConfirmation(id: number): Promise<RepairQuotation> {
  const { data } = await http.post<RepairQuotation>(`/repair-quotations/${id}/undo-confirmation`)

  return data
}

// An open one, or an invoiced one once its invoice is cancelled. It never reopens: a new one is made.
export async function cancelRepairQuotation({ id, reason }: { id: number; reason: string }): Promise<RepairQuotation> {
  const { data } = await http.post<RepairQuotation>(`/repair-quotations/${id}/cancel`, { reason })

  return data
}

// The newest 100, to catch up on changes the live stream may have missed (./live.ts).
export async function fetchRecentRepairQuotations(): Promise<RepairQuotationSummary[]> {
  const { data } = await http.get<{ data: RepairQuotationSummary[] }>("/repair-quotations", { params: { page: 1, limit: 100 } })

  return data.data
}

// The server's search over every repair quotation, of any age (Advanced search): the newest `limit` matches (at most
// 1,000) and how many there are. Every word of 3+ characters in `q` must match part of the quotation number, the
// repair or note number, or the customer's code or name.
export async function searchRepairQuotations(params: { q: string; limit?: number }) {
  const { data } = await http.get<{ data: RepairQuotationSummary[]; total: number }>("/repair-quotations", { params: { limit: 250, ...params } })

  return data
}

// How many there are in all (not deleted), for "120 of 1,318 …".
export async function fetchRepairQuotationCount(): Promise<number> {
  const { data } = await http.get<{ total: number }>("/repair-quotations", { params: { limit: 1 } })

  return data.total
}

// The rows of the repair quotations a live event named (at most 100). Not cached by the server, so never older than the
// event.
export async function fetchRepairQuotationsByIds(ids: number[]): Promise<RepairQuotationSummary[]> {
  const { data } = await http.get<RepairQuotationSummary[]>("/repair-quotations/by-ids", { params: { ids: ids.join(",") } })

  return data
}

// The list's window (see fetchRepairQuotations), loaded once per session and then kept up to date by the live stream
// (./live.ts). The newest are read again at the end, so a change made while the pages loaded isn't lost.
export function useRepairQuotations() {
  return useQuery({
    queryKey: ["repair-quotations", "list"],
    queryFn: async () => mergeRows(await fetchRepairQuotations(), await fetchRecentRepairQuotations(), madeSinceWindow),
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

// Advanced search. Kept fresh by the live stream (./live.ts); "" doesn't search.
export function useRepairQuotationSearch(q: string, filters: { limit?: number } = {}) {
  return useQuery({
    queryKey: ["repair-quotations", "search", q, filters],
    queryFn: () => searchRepairQuotations({ q, ...filters }),
    enabled: q.length > 0,
  })
}

// Kept fresh by the live stream (./live.ts).
export function useRepairQuotationCount() {
  return useQuery({ queryKey: ["repair-quotations", "count"], queryFn: fetchRepairQuotationCount })
}

// "" waits for an id.
export function useRepairQuotation(id: string) {
  return useQuery({ queryKey: ["repair-quotations", "detail", id], queryFn: () => fetchRepairQuotation(id), enabled: id !== "" })
}

// requestKey: one per open create form, so a second press returns the document the first made.
export function useCreateRepairQuotation(requestKey: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: NewRepairQuotation) => createRepairQuotation(body, requestKey),
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      // The repair and its note now show the quotation.
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`Created quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not create the quotation: ${error.message}`)
    },
  })
}

export function useUpdateRepairQuotation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: updateRepairQuotation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["repair-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`Saved quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not save the quotation: ${error.message}`)
    },
  })
}

export function useConfirmRepairQuotationPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: confirmRepairQuotationPayment,
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["repair-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`Confirmed payment for ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not confirm the payment: ${error.message}`)
    },
  })
}

export function useConfirmRepairQuotationCredit() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: confirmRepairQuotationCredit,
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["repair-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`Confirmed credit for ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not confirm the credit: ${error.message}`)
    },
  })
}

export function useUndoRepairQuotationConfirmation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: undoRepairQuotationConfirmation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["repair-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`${quotation.quotationNumber} is active again`)
    },
    onError: (error) => {
      toast.error(`Could not undo the confirmation: ${error.message}`)
    },
  })
}

export function useCancelRepairQuotation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: cancelRepairQuotation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<RepairQuotationSummary[]>(["repair-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["repair-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repairs", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["repair-received-notes", "detail"] })
      toast.success(`Cancelled quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not cancel the quotation: ${error.message}`)
    },
  })
}
