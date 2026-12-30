import { createColumnHelper } from "@tanstack/react-table"
import { useMemo } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useFormat } from "@/app/settings"
import { BranchFilter } from "@/components/BranchFilter"
import { DataGrid, type GridFeatures } from "@/components/DataGrid"
import { DocumentLink } from "@/components/DocumentLink"
import { SearchInput } from "@/components/SearchInput"
import { AdvancedSearchButton, ListWindowInfo } from "@/components/TopBarButton"
import { TopBarActions } from "@/components/TopBarActions"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAdvancedSearch, useBranchFilter } from "@/lib/listParams"
import { cn } from "@/lib/utils"
import { CreditNoteProgress } from "./CreditNoteStatus"
import { useCreditNoteCount, useCreditNotes, useCreditNoteSearch } from "./api"
import { invoiceNumberOf, statusLabels, typeLabels, type CreditNoteStatus, type CreditNoteSummary, type CreditNoteType } from "./types"

const columnHelper = createColumnHelper<GridFeatures, CreditNoteSummary>()

// The frosted look of the filter controls over the scene band.
const glass = "rounded-xl border border-foreground/10 bg-card/60 shadow-xs"
const statuses = Object.keys(statusLabels) as CreditNoteStatus[]

// No Create button: a credit note is made from the invoice it gives back on ("Create credit note" there).
export function CreditNotesPage() {
  const format = useFormat()
  const notes = useCreditNotes()

  const rows = notes.data

  const count = useCreditNoteCount()

  const advanced = useAdvancedSearch()

  const branch = useBranchFilter()

  const found = useCreditNoteSearch(advanced.query, { limit: advanced.limit })

  // The filters live in the URL, like the search, so a filtered list can be shared and survives going back.
  const [searchParams, setSearchParams] = useSearchParams()

  const status = searchParams.get("status") as CreditNoteStatus | null

  const type = searchParams.get("type") as CreditNoteType | null

  // A changed filter changes the rows, so the grid goes back to its first page.
  const setFilter = (name: string, value: string | undefined) =>
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params)
        if (value) next.set(name, value)
        else next.delete(name)
        next.delete("page")
        return next
      },
      { replace: true },
    )

  // Everything but the status, so each status tab can count what it would show.
  const matchesOthers = useMemo(
    () => (note: CreditNoteSummary) => branch.matches(note) && (!type || note.type === type),
    [branch, type],
  )

  const rowFilter = useMemo(
    () => (note: CreditNoteSummary) => (!status || note.status === status) && matchesOthers(note),
    [status, matchesOthers],
  )

  const statusCount = (key: CreditNoteStatus | undefined) =>
    rows?.filter((note) => (!key || note.status === key) && matchesOthers(note)).length

  // Status is a searchable column, so typing "pending" in the search box shows only those.
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("creditNoteNumber", {
          header: "Credit note No.",
          cell: (info) => (
            <Link
              to={`/credit-notes/${info.row.original.id}`}
              className="inline-block rounded-md border bg-muted/50 px-2 py-1 font-mono text-xs font-medium tabular-nums hover:underline"
            >
              {info.getValue()}
            </Link>
          ),
        }),
        columnHelper.accessor((note) => invoiceNumberOf(note), {
          id: "invoice",
          header: "Invoice No.",
          cell: (info) => (
            <DocumentLink permission="INVOICES.VIEW" to={`/invoices/${info.row.original.invoiceId}`}>
              {info.getValue()}
            </DocumentLink>
          ),
        }),
        columnHelper.accessor((note) => `${note.customer.code} - ${note.customer.name}`, {
          id: "customer",
          header: "Customer",
          cell: ({ row: { original: note } }) => (
            <div className="min-w-0">
              <div className="max-w-72 truncate font-medium" title={note.customer.name}>
                {note.customer.name}
              </div>
              <div className="text-xs text-muted-foreground">{note.customer.code}</div>
            </div>
          ),
        }),
        columnHelper.accessor((note) => typeLabels[note.type], { id: "type", header: "Type" }),
        columnHelper.accessor((note) => note.creator?.name ?? "—", { id: "createdBy", header: "Created by" }),
        columnHelper.accessor((note) => note.approvedAt ?? note.createdAt, {
          id: "date",
          header: "Date",
          cell: (info) => <span className="whitespace-nowrap">{format.date(info.getValue())}</span>,
        }),
        columnHelper.accessor("grandTotal", {
          header: () => <div className="text-right">Total</div>,
          // A cancelled one gives nothing back; its total stays on the detail page.
          cell: (info) => (
            <div
              className={cn(
                "text-right whitespace-nowrap tabular-nums",
                info.row.original.status === "cancelled" && "text-muted-foreground line-through",
              )}
            >
              {format.money(info.getValue())}
            </div>
          ),
        }),
        columnHelper.accessor((note) => statusLabels[note.status], {
          id: "status",
          header: "Status",
          cell: (info) => <CreditNoteProgress status={info.row.original.status} compact />,
        }),
      ]),
    [format],
  )

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <TopBarActions>
        <SearchInput placeholder="Search credit note no., invoice no., customer…" />
        <AdvancedSearchButton search={advanced} />
        <ListWindowInfo loaded={rows?.length} total={count.data} label="credit notes" />
      </TopBarActions>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Credit notes</h1>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <nav className={cn(glass, "flex flex-wrap gap-0.5 p-1")} aria-label="Status">
          {[undefined, ...statuses].map((key) => (
            <button
              key={key ?? "all"}
              type="button"
              aria-current={(status ?? undefined) === key ? "page" : undefined}
              onClick={() => setFilter("status", key)}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm whitespace-nowrap transition-colors",
                (status ?? undefined) === key
                  ? "bg-card font-semibold text-foreground shadow-sm"
                  : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {key ? statusLabels[key] : "All"}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {statusCount(key)?.toLocaleString()}
              </span>
            </button>
          ))}
        </nav>
        <Select value={type ?? "all"} onValueChange={(value) => setFilter("type", value === "all" ? undefined : value)}>
          <SelectTrigger className={cn(glass, "h-10")} aria-label="Type">
            <span className="text-muted-foreground">Type:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {Object.entries(typeLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <BranchFilter filter={branch} className={cn(glass, "h-10 w-auto")} />
      </div>
      <DataGrid
        columns={columns}
        query={notes}
        found={found}
        rowFilter={rowFilter}
        label="credit notes"
        getRowId={(note) => String(note.id)}
        rowHref={(note) => `/credit-notes/${note.id}`}
      />
    </div>
  )
}
