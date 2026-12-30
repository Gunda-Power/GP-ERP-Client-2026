import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { mergeRows } from "@/app/liveList"
import { fetchAll, http } from "@/lib/http"
import { listSince, madeSinceWindow } from "@/lib/listParams"
import { serverFiguresOf } from "@/pages/MoneyDocuments/totalsCheck"
import type { CreditableInvoice, CreditNote, CreditNoteSummary, CreditNoteUpdate, NewCreditNote } from "./types"

// The list's window, without lines: the credit notes made in the last 3 months and every older one still pending. Older
// ones are found with searchCreditNotes.
export function fetchCreditNotes(): Promise<CreditNoteSummary[]> {
  return fetchAll<CreditNoteSummary>("/credit-notes", { since: listSince })
}

export async function fetchCreditNote(id: string): Promise<CreditNote> {
  const { data } = await http.get<CreditNote>(`/credit-notes/${id}`)

  return data
}

// What an invoice can still be credited, line by line. The server refuses (409) an invoice that can't be credited.
export async function fetchCreditableInvoice(invoiceId: string): Promise<CreditableInvoice> {
  const { data } = await http.get<CreditableInvoice>("/credit-notes/creditable", { params: { invoiceId } })

  return data
}

// The same for a note being edited: what the note itself credits is free again.
export async function fetchCreditableInvoiceOfNote(id: string): Promise<CreditableInvoice> {
  const { data } = await http.get<CreditableInvoice>(`/credit-notes/${id}/creditable`)

  return data
}

export async function createCreditNote(body: NewCreditNote, requestKey: string): Promise<CreditNote> {
  const { data } = await http.post<CreditNote>("/credit-notes", body, { headers: { "Idempotency-Key": requestKey } })

  return data
}

export async function updateCreditNote({ id, ...fields }: CreditNoteUpdate): Promise<CreditNote> {
  const { data } = await http.patch<CreditNote>(`/credit-notes/${id}`, fields)

  return data
}

export async function approveCreditNote(id: number): Promise<CreditNote> {
  const { data } = await http.post<CreditNote>(`/credit-notes/${id}/approve`)

  return data
}

export async function rejectCreditNote({ id, reason }: { id: number; reason: string }): Promise<CreditNote> {
  const { data } = await http.post<CreditNote>(`/credit-notes/${id}/reject`, { reason })

  return data
}

export async function cancelCreditNote({ id, reason }: { id: number; reason: string }): Promise<CreditNote> {
  const { data } = await http.post<CreditNote>(`/credit-notes/${id}/cancel`, { reason })

  return data
}

// The newest 100, to catch up on changes the live stream may have missed (./live.ts).
export async function fetchRecentCreditNotes(): Promise<CreditNoteSummary[]> {
  const { data } = await http.get<{ data: CreditNoteSummary[] }>("/credit-notes", { params: { page: 1, limit: 100 } })

  return data.data
}

// The server's search over every credit note, of any age (Advanced search): the newest `limit` matches (at most 1,000)
// and how many there are. Every word of 3+ characters in `q` must match.
export async function searchCreditNotes(params: { q: string; limit?: number }) {
  const { data } = await http.get<{ data: CreditNoteSummary[]; total: number }>("/credit-notes", { params: { limit: 250, ...params } })

  return data
}

// How many there are in all (not deleted), for "120 of 1,585 …".
export async function fetchCreditNoteCount(): Promise<number> {
  const { data } = await http.get<{ total: number }>("/credit-notes", { params: { limit: 1 } })

  return data.total
}

// The rows of the credit notes a live event named (at most 100). Not cached by the server, so never older than the event.
export async function fetchCreditNotesByIds(ids: number[]): Promise<CreditNoteSummary[]> {
  const { data } = await http.get<CreditNoteSummary[]>("/credit-notes/by-ids", { params: { ids: ids.join(",") } })

  return data
}

// The list's window (see fetchCreditNotes), loaded once per session and then kept up to date by the live stream
// (./live.ts), so it never goes stale. The newest are read again at the end, so a change made while the pages loaded
// isn't lost.
export function useCreditNotes() {
  return useQuery({
    queryKey: ["credit-notes", "list"],
    queryFn: async () => mergeRows(await fetchCreditNotes(), await fetchRecentCreditNotes(), madeSinceWindow),
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

// Advanced search. Kept fresh by the live stream (./live.ts); "" doesn't search.
export function useCreditNoteSearch(q: string, filters: { limit?: number } = {}) {
  return useQuery({
    queryKey: ["credit-notes", "search", q, filters],
    queryFn: () => searchCreditNotes({ q, ...filters }),
    enabled: q.length > 0,
  })
}

// Kept fresh by the live stream (./live.ts).
export function useCreditNoteCount() {
  return useQuery({ queryKey: ["credit-notes", "count"], queryFn: fetchCreditNoteCount })
}

export function useCreditNote(id: string) {
  return useQuery({ queryKey: ["credit-notes", "detail", id], queryFn: () => fetchCreditNote(id) })
}

// Always asked again when the form opens: another credit note may have taken some of it.
export function useCreditableInvoice(invoiceId: string) {
  return useQuery({
    queryKey: ["credit-notes", "creditable", "invoice", invoiceId],
    queryFn: () => fetchCreditableInvoice(invoiceId),
    gcTime: 0,
  })
}

export function useCreditableInvoiceOfNote(id: string) {
  return useQuery({
    queryKey: ["credit-notes", "creditable", "note", id],
    queryFn: () => fetchCreditableInvoiceOfNote(id),
    gcTime: 0,
  })
}

// requestKey: one per open create form, so a second press returns the document the first made.
export function useCreateCreditNote(requestKey: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: NewCreditNote) => createCreditNote(body, requestKey),
    onSuccess: (note) => {
      queryClient.setQueryData<CreditNoteSummary[]>(["credit-notes", "list"], (list) => list && mergeRows(list, [note], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["invoices", "detail"] })
      toast.success(`Created credit note ${note.creditNoteNumber}`)
    },
    onError: (error) => {
      // Another credit note took some of what was left meanwhile: the form gets the new figures.
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "creditable"] })
      if (serverFiguresOf(error)) toast.error("What is left on the invoice changed, so nothing was saved. Check the new figures and save again.")
      else toast.error(`Could not create credit note: ${error.message}`)
    },
  })
}

export function useUpdateCreditNote() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: updateCreditNote,
    onSuccess: (note) => {
      queryClient.setQueryData<CreditNoteSummary[]>(["credit-notes", "list"], (list) => list && mergeRows(list, [note], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["invoices", "detail"] })
      toast.success(`Saved credit note ${note.creditNoteNumber}`)
    },
    onError: (error) => {
      // Another credit note took some of what was left meanwhile: the form gets the new figures.
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "creditable"] })
      if (serverFiguresOf(error)) toast.error("What is left on the invoice changed, so nothing was saved. Check the new figures and save again.")
      else toast.error(`Could not save credit note: ${error.message}`)
    },
  })
}

export function useApproveCreditNote() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: approveCreditNote,
    onSuccess: (note) => {
      queryClient.setQueryData<CreditNoteSummary[]>(["credit-notes", "list"], (list) => list && mergeRows(list, [note], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["invoices", "detail"] })
      toast.success(`Approved credit note ${note.creditNoteNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not approve credit note: ${error.message}`)
    },
  })
}

export function useRejectCreditNote() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: rejectCreditNote,
    onSuccess: (note) => {
      queryClient.setQueryData<CreditNoteSummary[]>(["credit-notes", "list"], (list) => list && mergeRows(list, [note], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["invoices", "detail"] })
      toast.success(`Rejected credit note ${note.creditNoteNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not reject credit note: ${error.message}`)
    },
  })
}

export function useCancelCreditNote() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: cancelCreditNote,
    onSuccess: (note) => {
      queryClient.setQueryData<CreditNoteSummary[]>(["credit-notes", "list"], (list) => list && mergeRows(list, [note], madeSinceWindow))
      void queryClient.invalidateQueries({ queryKey: ["credit-notes", "detail"] })
      void queryClient.invalidateQueries({ queryKey: ["invoices", "detail"] })
      toast.success(`Cancelled credit note ${note.creditNoteNumber}`)
    },
    onError: (error) => {
      toast.error(`Could not cancel credit note: ${error.message}`)
    },
  })
}
