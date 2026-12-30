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
import { useWarrantyQuotationCount, useWarrantyQuotationSearch, useWarrantyQuotations } from "./api"
import type { WarrantyQuotationSummary } from "./types"

const columnHelper = createColumnHelper<GridFeatures, WarrantyQuotationSummary>()

// No Create button: a warranty quotation is made from its troubleshoot, once the replacement is confirmed.
export function WarrantyQuotationsPage() {
  const format = useFormat()
  const quotations = useWarrantyQuotations()
  const count = useWarrantyQuotationCount()
  const advanced = useAdvancedSearch()
  const branch = useBranchFilter()
  const found = useWarrantyQuotationSearch(advanced.query, { limit: advanced.limit })
  // The faulty unit's model and serial are a searchable column, so a serial typed in the box finds its claim's quotation.
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("quotationNumber", {
          id: "number",
          header: "Quotation No.",
          cell: (info) => (
            <Link to={`/warranty-quotations/${info.row.original.id}`} className="font-medium hover:underline">
              {info.getValue()}
            </Link>
          ),
        }),
        columnHelper.accessor("quotationDate", { header: "Date", cell: (info) => format.date(info.getValue()) }),
        columnHelper.accessor((quotation) => quotation.warrantyClaim?.troubleshootNumber ?? "", {
          id: "claim",
          header: "Troubleshoot No.",
          // Only an old one can name no troubleshoot.
          cell: (info) =>
            info.row.original.warrantyClaimId ? (
              <DocumentLink permission="TROUBLESHOOTS.VIEW" to={`/troubleshoots/${info.row.original.warrantyClaimId}`}>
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
        columnHelper.accessor((quotation) => [quotation.warrantyClaim?.model, quotation.warrantyClaim?.serialNumber].filter(Boolean).join(" "), {
          id: "faulty",
          header: "Faulty unit",
          cell: (info) => (
            <div className="max-w-72 whitespace-normal">
              {info.row.original.warrantyClaim?.model}
              {info.row.original.warrantyClaim?.serialNumber && (
                <span className="block font-mono text-xs text-muted-foreground">{info.row.original.warrantyClaim?.serialNumber}</span>
              )}
            </div>
          ),
        }),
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
        <SearchInput placeholder="Search quotation no., troubleshoot no., customer, model, serial…" />
        <AdvancedSearchButton search={advanced} />
        <BranchFilter filter={branch} />
        <ListWindowInfo loaded={quotations.data?.length} total={count.data} label="warranty quotations" />
      </TopBarActions>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Warranty quotations</h1>
      </div>
      <DataGrid
        columns={columns}
        query={quotations}
        found={found}
        rowFilter={branch.matches}
        label="warranty quotations"
        getRowId={(quotation) => String(quotation.id)}
        rowHref={(quotation) => `/warranty-quotations/${quotation.id}`}
      />
    </div>
  )
}
