import { createColumnHelper } from "@tanstack/react-table"
import { useMemo } from "react"
import { Link } from "react-router-dom"
import { useFormat } from "@/app/settings"
import { BranchFilter } from "@/components/BranchFilter"
import { DataGrid, type GridFeatures } from "@/components/DataGrid"
import { DocumentLink } from "@/components/DocumentLink"
import { SearchInput } from "@/components/SearchInput"
import { AdvancedSearchButton, ListWindowInfo } from "@/components/TopBarButton"
import { TopBarActions } from "@/components/TopBarActions"
import { useAdvancedSearch, useBranchFilter } from "@/lib/listParams"
import { cn } from "@/lib/utils"
import { QuotationProgress } from "@/pages/MoneyDocuments/Quotations/QuotationsPage"
import { isCancelled, statusLabels } from "@/pages/MoneyDocuments/Quotations/types"
import { useRepairQuotationCount, useRepairQuotationSearch, useRepairQuotations } from "./api"
import type { RepairQuotationSummary } from "./types"

const columnHelper = createColumnHelper<GridFeatures, RepairQuotationSummary>()

// No Create button: a repair quotation is made from its repair.
export function RepairQuotationsPage() {
  const format = useFormat()
  const quotations = useRepairQuotations()
  const count = useRepairQuotationCount()
  const advanced = useAdvancedSearch()
  const branch = useBranchFilter()
  const found = useRepairQuotationSearch(advanced.query, { limit: advanced.limit })
  // The items' models and serials are searchable columns, so a serial typed in the box finds its quotation.
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("quotationNumber", {
          id: "number",
          header: "Quotation No.",
          cell: (info) => (
            <Link to={`/repair-quotations/${info.row.original.id}`} className="font-medium hover:underline">
              {info.getValue()}
            </Link>
          ),
        }),
        columnHelper.accessor("quotationDate", { header: "Date", cell: (info) => format.date(info.getValue()) }),
        columnHelper.accessor((quotation) => quotation.repair?.repairNumber ?? "", {
          id: "repair",
          header: "Repair No.",
          // Only an old one can name no repair.
          cell: (info) =>
            info.row.original.repairId ? (
              <DocumentLink permission="REPAIRS.VIEW" to={`/repairs/${info.row.original.repairId}`}>
                {info.getValue()}
              </DocumentLink>
            ) : (
              "-"
            ),
        }),
        columnHelper.accessor((quotation) => `${quotation.customer.code} ${quotation.customer.name}`, {
          id: "customer",
          header: "Customer",
          cell: (info) => <div className="max-w-64 whitespace-normal">{info.row.original.customer.name}</div>,
        }),
        columnHelper.accessor(
          (quotation) => (quotation.repair?.repairReceivedNote.items ?? []).map((item) => [item.model, item.serialNumber].filter(Boolean).join(" ")).join(", "),
          {
            id: "items",
            header: "Items",
            cell: (info) => (
              <ul className="max-w-80 space-y-0.5 whitespace-normal">
                {info.row.original.repair?.repairReceivedNote.items.map((item, index) => (
                  <li key={index}>
                    {item.model}
                    {item.serialNumber && <span className="ml-1 font-mono text-xs text-muted-foreground">{item.serialNumber}</span>}
                  </li>
                ))}
              </ul>
            ),
          },
        ),
        columnHelper.accessor("grandTotal", {
          header: "Total",
          // A cancelled quotation is worth nothing; its total stays on the detail page.
          cell: (info) => (
            <span className={cn("tabular-nums", isCancelled(info.row.original.status) && "text-muted-foreground line-through")}>
              {format.money(info.getValue())}
            </span>
          ),
        }),
        columnHelper.accessor((quotation) => statusLabels[quotation.status], {
          id: "status",
          header: "Status",
          cell: (info) => <QuotationProgress status={info.row.original.status} compact />,
        }),
      ]),
    [format],
  )

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <TopBarActions>
        <SearchInput placeholder="Search quotation no., repair no., customer, model, serial…" />
        <AdvancedSearchButton search={advanced} />
        <BranchFilter filter={branch} />
        <ListWindowInfo loaded={quotations.data?.length} total={count.data} label="repair quotations" />
      </TopBarActions>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Repair quotations</h1>
      </div>
      <DataGrid
        columns={columns}
        query={quotations}
        found={found}
        rowFilter={branch.matches}
        label="repair quotations"
        getRowId={(quotation) => String(quotation.id)}
        rowHref={(quotation) => `/repair-quotations/${quotation.id}`}
      />
    </div>
  )
}
