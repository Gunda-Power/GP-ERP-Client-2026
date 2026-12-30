import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { mergeRows } from "@/app/liveList"
import { fetchAll, http } from "@/lib/http"
import { listSince, madeSinceWindow } from "@/lib/listParams"
import type { NewWarrantyQuotation, WarrantyQuotation, WarrantyQuotationSummary, WarrantyQuotationUpdate } from "./types"

// The list's window: the warranty quotations made in the last 3 months and every older one still open, so the grid can
// search, sort and page them in the browser. Older ones are found with searchWarrantyQuotations.
export function fetchWarrantyQuotations(): Promise<WarrantyQuotationSummary[]> {
  return fetchAll<WarrantyQuotationSummary>("/warranty-quotations", { since: listSince })
}

export async function fetchWarrantyQuotation(id: string): Promise<WarrantyQuotation> {
  const { data } = await http.get<WarrantyQuotation>(`/warranty-quotations/${id}`)

  return data
}

// For a claim confirmed for replacement (emailed or not): the replacement products at 0.00 and the claim's fee.
export async function createWarrantyQuotation(body: NewWarrantyQuotation, requestKey: string): Promise<WarrantyQuotation> {
  const { data } = await http.post<WarrantyQuotation>("/warranty-quotations", body, { headers: { "Idempotency-Key": requestKey } })

  return data
}

// Active and expired ones only.
export async function updateWarrantyQuotation({ id, ...changes }: WarrantyQuotationUpdate): Promise<WarrantyQuotation> {
  const { data } = await http.patch<WarrantyQuotation>(`/warranty-quotations/${id}`, changes)

  return data
}

// Only one with a fee: a 0.00 one has nothing to confirm.
export async function confirmWarrantyQuotationPayment(id: number): Promise<WarrantyQuotation> {
  const { data } = await http.post<WarrantyQuotation>(`/warranty-quotations/${id}/confirm-payment`)

  return data
}

export async function confirmWarrantyQuotationCredit(id: number): Promise<WarrantyQuotation> {
  const { data } = await http.post<WarrantyQuotation>(`/warranty-quotations/${id}/confirm-credit`)

  return data
}

// Back to active, so it can be edited.
export async function undoWarrantyQuotationConfirmation(id: number): Promise<WarrantyQuotation> {
  const { data } = await http.post<WarrantyQuotation>(`/warranty-quotations/${id}/undo-confirmation`)

  return data
}

// An open one, or an invoiced one once its invoice is cancelled. It never reopens: a new one is made.
export async function cancelWarrantyQuotation({ id, reason }: { id: number; reason: string }): Promise<WarrantyQuotation> {
  const { data } = await http.post<WarrantyQuotation>(`/warranty-quotations/${id}/cancel`, { reason })

  return data
}

// The newest 100, to catch up on changes the live stream may have missed (./live.ts).
export async function fetchRecentWarrantyQuotations(): Promise<WarrantyQuotationSummary[]> {
  const { data } = await http.get<{ data: WarrantyQuotationSummary[] }>("/warranty-quotations", { params: { page: 1, limit: 100 } })

  return data.data
}

// The server's search over every warranty quotation, of any age (Advanced search): the newest `limit` matches (at most
// 1,000) and how many there are. Every word of 3+ characters in `q` must match part of the quotation number, the
// troubleshoot number, the faulty unit's serial, or the customer's code or name.
export async function searchWarrantyQuotations(params: { q: string; limit?: number }) {
  const { data } = await http.get<{ data: WarrantyQuotationSummary[]; total: number }>("/warranty-quotations", { params: { limit: 250, ...params } })

  return data
}

// How many there are in all (not deleted), for "120 of 1,318 …".
export async function fetchWarrantyQuotationCount(): Promise<number> {
  const { data } = await http.get<{ total: number }>("/warranty-quotations", { params: { limit: 1 } })

  return data.total
}

// The rows of the warranty quotations a live event named (at most 100). Not cached by the server, so never older than the
// event.
export async function fetchWarrantyQuotationsByIds(ids: number[]): Promise<WarrantyQuotationSummary[]> {
  const { data } = await http.get<WarrantyQuotationSummary[]>("/warranty-quotations/by-ids", { params: { ids: ids.join(",") } })

  return data
}

// The list's window (see fetchWarrantyQuotations), loaded once per session and then kept up to date by the live stream
// (./live.ts). The newest are read again at the end, so a change made while the pages loaded isn't lost.
export function useWarrantyQuotations() {
  return useQuery({
    queryKey: ["warranty-quotations", "list"],
    queryFn: async () => mergeRows(await fetchWarrantyQuotations(), await fetchRecentWarrantyQuotations(), madeSinceWindow),
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

// Advanced search. Kept fresh by the live stream (./live.ts); "" doesn't search.
export function useWarrantyQuotationSearch(q: string, filters: { limit?: number } = {}) {
  return useQuery({
    queryKey: ["warranty-quotations", "search", q, filters],
    queryFn: () => searchWarrantyQuotations({ q, ...filters }),
    enabled: q.length > 0,
  })
}

// Kept fresh by the live stream (./live.ts).
export function useWarrantyQuotationCount() {
  return useQuery({ queryKey: ["warranty-quotations", "count"], queryFn: fetchWarrantyQuotationCount })
}

// "" waits for an id.
export function useWarrantyQuotation(id: string) {
  return useQuery({ queryKey: ["warranty-quotations", "detail", id], queryFn: () => fetchWarrantyQuotation(id), enabled: id !== "" })
}

// requestKey: one per open create form, so a second press returns the document the first made.
export function useCreateWarrantyQuotation(requestKey: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: NewWarrantyQuotation) => createWarrantyQuotation(body, requestKey),
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      // The claim now shows the quotation.
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`Created quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not create the quotation: ${error.message}`)
    },
  })
}

export function useUpdateWarrantyQuotation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: updateWarrantyQuotation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["warranty-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`Saved quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not save the quotation: ${error.message}`)
    },
  })
}

export function useConfirmWarrantyQuotationPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: confirmWarrantyQuotationPayment,
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["warranty-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`Confirmed payment for ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not confirm the payment: ${error.message}`)
    },
  })
}

export function useConfirmWarrantyQuotationCredit() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: confirmWarrantyQuotationCredit,
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["warranty-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`Confirmed credit for ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not confirm the credit: ${error.message}`)
    },
  })
}

export function useUndoWarrantyQuotationConfirmation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: undoWarrantyQuotationConfirmation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["warranty-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`${quotation.quotationNumber} is active again`)
    },
    onError: (error) => {
      toast.error(`Could not undo the confirmation: ${error.message}`)
    },
  })
}

export function useCancelWarrantyQuotation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: cancelWarrantyQuotation,
    onSuccess: (quotation) => {
      queryClient.setQueryData<WarrantyQuotationSummary[]>(["warranty-quotations", "list"], (list) => list && mergeRows(list, [quotation], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["warranty-quotations", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["troubleshoots", "detail"] })
      toast.success(`Cancelled quotation ${quotation.quotationNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not cancel the quotation: ${error.message}`)
    },
  })
}
