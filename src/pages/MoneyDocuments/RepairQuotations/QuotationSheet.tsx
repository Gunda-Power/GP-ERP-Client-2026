import { Fragment, type ReactNode } from "react"
import { company } from "@/app/company"
import { useAddressCountry } from "@/app/countries"
import { useFormat } from "@/app/settings"
import { DocumentLink } from "@/components/DocumentLink"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { useBranchName } from "@/pages/Admin/api"
import { InvoiceStatusLabel } from "@/pages/MoneyDocuments/Invoices/InvoiceStatus"
import { invoiceNumberOf } from "@/pages/MoneyDocuments/Invoices/types"
import { LineBreakdown } from "@/pages/MoneyDocuments/LineBreakdown"
import { fromCents, toCents } from "@/pages/MoneyDocuments/preview"
import { QuotationProgress } from "@/pages/MoneyDocuments/Quotations/QuotationsPage"
import { isCancelled, paymentTermsLabel, type QuotationStatus } from "@/pages/MoneyDocuments/Quotations/types"
import type { AfterSalesQuotationDetail, AfterSalesQuotationSummary, QuotedJob } from "./types"

// Same colours as the sales quotation page.
function statusBand(status: QuotationStatus) {
  if (isCancelled(status)) return "bg-destructive"

  if (status === "expired") return "bg-chart-3"

  if (status === "paymentConfirmed" || status === "creditConfirmed") return "bg-status-confirmed"

  if (status === "invoiceCreated") return "bg-status-done"

  return "bg-status-open"
}

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

interface QuotationSheetProps {
  // "Repair quotation"
  title: string
  quotation: Omit<AfterSalesQuotationSummary, "customer"> & AfterSalesQuotationDetail
  job: QuotedJob
  // Where its invoices open: "/repair-invoices", "/warranty-invoices".
  invoicesPath: "/repair-invoices" | "/warranty-invoices"
  // What needs the user's attention, above the sheet.
  notice?: ReactNode
}

// The body of a repair's and a warranty claim's quotation page, laid out like the printed quotation (QuotationPaper.tsx).
export function QuotationSheet({ title, quotation, job, invoicesPath, notice }: QuotationSheetProps) {
  const format = useFormat()
  const branchName = useBranchName(quotation.branchId)
  const addressCountry = useAddressCountry()

  const { customer, items, invoices, status } = quotation

  const vatRate = quotation.serviceTaxRate ?? items[0]?.taxRate ?? 0

  const address = [customer.houseNumber, customer.street, customer.city, customer.district, addressCountry(customer.country)].filter(Boolean).join(", ")

  const hasDiscounts = quotation.discountTotal > 0

  const totals: [string, number][] = [
    ["Subtotal", fromCents(toCents(quotation.subtotal) - toCents(quotation.discountTotal))],
    [`${vatRate}% VAT`, quotation.taxTotal],
  ]

  // Who did it and when, e.g. "9 Nov 2026, 10:15 by Nimal".
  const when = (at: string, by: { name: string } | null) => `${format.dateTime(at)}${by ? ` by ${by.name}` : ""}`

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {title} {quotation.quotationNumber}
        </h1>
        <div className="w-full max-w-md">
          <QuotationProgress status={status} />
        </div>
      </div>
      {notice}
      {status === "expired" && quotation.cancelReason && (
        <p className="rounded-md border border-chart-3/40 bg-chart-3/10 px-3 py-2 text-sm">
          <span className="font-medium text-chart-3">Expired: </span>
          {quotation.cancelReason}
          {quotation.cancelledAt && <span className="text-muted-foreground"> · {format.dateTime(quotation.cancelledAt)}</span>}
        </p>
      )}
      {isCancelled(status) && quotation.cancelReason && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span className="font-medium text-destructive">Cancelled: </span>
          {quotation.cancelReason}
          {quotation.cancelledAt && <span className="text-muted-foreground"> · {when(quotation.cancelledAt, quotation.canceller)}</span>}
        </p>
      )}
      <div className="relative pt-3">
        <div aria-hidden className={cn(backCardClass, statusBand(status))}>
          <div className={backCardFadeClass} />
        </div>
        <Card className={glassCardClass}>
          <div className={glassEdgeClass} />
          <div className="flex flex-col gap-6 p-5 text-sm sm:p-8">
            <img src="/document-logo.png" alt={company.name} className="w-48 sm:w-60" />
            <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
              <div className="space-y-5">
                <address className="text-xs leading-relaxed not-italic text-muted-foreground">
                  <p>{company.street}</p>
                  <p>
                    {company.city}, {company.country}
                  </p>
                  <p>VAT Registration No: {company.vatNumber}</p>
                  <p>TIN No: {company.tin}</p>
                  <p>{company.phones}</p>
                  <p>
                    {company.email} / {company.website}
                  </p>
                </address>
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Bill To:</p>
                  <div className="max-w-sm rounded-md border border-foreground/60 px-3 py-2.5 text-xs leading-relaxed">
                    <DocumentLink permission="CUSTOMERS.VIEW" to={`/customers/${customer.id}`}>
                      {customer.name}
                    </DocumentLink>
                    {address && <p>{address}</p>}
                    {customer.phones.length > 0 && <p>{customer.phones.join(" / ")}</p>}
                    {customer.email && <p>{customer.email}</p>}
                    {customer.contactPerson && (
                      <p>
                        {customer.contactPerson}
                        {customer.contactPhones.length > 0 && ` · ${customer.contactPhones.join(" / ")}`}
                      </p>
                    )}
                    {customer.vatNumber && <p>VAT No: {customer.vatNumber}</p>}
                  </div>
                </div>
              </div>
              <div className="sm:w-72">
                <h2 className="mb-2 text-base font-semibold tracking-wide">QUOTATION</h2>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs [&_dd]:text-right [&_dt]:text-muted-foreground">
                  <dt>Quotation No.</dt>
                  <dd>{quotation.quotationNumber}</dd>
                  <dt>Date</dt>
                  <dd>{format.date(quotation.quotationDate)}</dd>
                  {quotation.validUntil && (
                    <>
                      <dt>Valid Until</dt>
                      <dd>{format.date(quotation.validUntil)}</dd>
                    </>
                  )}
                  {job.references.map((reference) => (
                    <Fragment key={reference.label}>
                      <dt>{reference.label}</dt>
                      <dd>
                        <DocumentLink permission={reference.permission} to={reference.to}>
                          {reference.number}
                        </DocumentLink>
                      </dd>
                    </Fragment>
                  ))}
                  <dt>Customer Code</dt>
                  <dd>{customer.code}</dd>
                </dl>
              </div>
            </div>
            {job.units.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] border-y text-xs">
                  <thead className="border-b font-semibold">
                    <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:text-left">
                      <th className="w-10">#</th>
                      <th>{job.unitsHeading}</th>
                      <th>Serial Number</th>
                    </tr>
                  </thead>
                  <tbody>
                    {job.units.map((unit, index) => (
                      <tr key={index} className="border-b last:border-b-0 [&>td]:px-2 [&>td]:py-2">
                        <td>{index + 1}</td>
                        <td>{unit.model}</td>
                        <td className="font-mono">{unit.serialNumber ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {job.details.length > 0 && (
              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                {job.details.map(([label, value]) => (
                  <Info key={label} label={label}>
                    {value}
                  </Info>
                ))}
              </dl>
            )}
            {/* The lines and the charge, as on the printed quotation. Only this table scrolls sideways on a phone. */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-y text-xs">
                <thead className="border-b font-semibold">
                  <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:text-center">
                    <th className="w-10">#</th>
                    <th className="text-left!">Item Description</th>
                    <th>Qty.</th>
                    <th className="text-right!">Unit Price</th>
                    {hasDiscounts && <th className="text-right!">Total Disc.</th>}
                    <th className="text-right!">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <Fragment key={item.id}>
                      <tr
                        className={cn("[&>td]:px-2 [&>td]:pt-3 [&>td]:text-center", item.subtotal === 0 ? "border-b [&>td]:pb-3" : "[&>td]:pb-1")}
                      >
                        <td>{index + 1}</td>
                        <td className="text-left! leading-relaxed">
                          {item.description}
                          <span className="block">
                            <DocumentLink permission="PRODUCTS.VIEW" to={`/products/${item.productId}`}>
                              {item.product.sku}
                            </DocumentLink>
                          </span>
                        </td>
                        <td className="tabular-nums">{item.quantity}</td>
                        <td className="text-right! tabular-nums">{format.money(item.unitPrice)}</td>
                        {hasDiscounts && <td className="text-right! tabular-nums">{item.discountAmount ? format.money(item.discountAmount) : "-"}</td>}
                        <td className="text-right! tabular-nums">{format.money(fromCents(toCents(item.subtotal) - toCents(item.discountAmount)))}</td>
                      </tr>
                      {/* How the saved line's amount is made up (the server's figures as they are); a 0.00 line has nothing to show. */}
                      {item.subtotal !== 0 && (
                        <tr className="border-b">
                          <td />
                          <td colSpan={hasDiscounts ? 5 : 4} className="px-2 pb-3">
                            <LineBreakdown
                              subtotal={item.subtotal}
                              discount={item.discountAmount}
                              taxable={fromCents(toCents(item.lineTotal) - toCents(item.taxAmount))}
                              vatRate={item.taxRate}
                              vat={item.taxAmount}
                              total={item.lineTotal}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                  {quotation.serviceCharge !== null && (
                    <tr className="[&>td]:px-2 [&>td]:py-3 [&>td]:text-center">
                      <td>{items.length + 1}</td>
                      <td className="text-left!">
                        {job.chargeLabel}
                        {quotation.serviceTaxRate === 0 && <span className="block text-muted-foreground">No VAT added</span>}
                      </td>
                      <td>1</td>
                      <td className="text-right! tabular-nums">{format.money(quotation.serviceCharge)}</td>
                      {hasDiscounts && <td className="text-right!">-</td>}
                      <td className="text-right! tabular-nums">{format.money(quotation.serviceCharge)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-xs">
              {totals.map(([label, value]) => (
                <Fragment key={label}>
                  <dt className="text-right font-semibold uppercase">{label}</dt>
                  <dd className="text-right tabular-nums">{format.money(value)}</dd>
                </Fragment>
              ))}
              <dt className="border-t pt-2 text-right font-semibold uppercase">Total</dt>
              <dd className="border-t pt-2 text-right font-semibold tabular-nums">{format.money(quotation.grandTotal)}</dd>
            </dl>
          </div>
        </Card>
      </div>
      <Card className="gap-0 p-5 text-sm shadow-card">
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {invoices.length > 0 && (
            <Info label={invoices.length === 1 ? "Invoice" : "Invoices"}>
              {invoices.map((invoice) => (
                <span key={invoice.id} className="block">
                  <DocumentLink
                    permission={invoicesPath === "/repair-invoices" ? "REPAIR_INVOICES.VIEW" : "WARRANTY_INVOICES.VIEW"}
                    to={`${invoicesPath}/${invoice.id}`}
                  >
                    {invoiceNumberOf(invoice)}
                  </DocumentLink>{" "}
                  <InvoiceStatusLabel invoice={invoice} />
                </span>
              ))}
            </Info>
          )}
          <Info label="Payment terms">{paymentTermsLabel(quotation.paymentTerms)}</Info>
          <Info label="Terms">{quotation.terms}</Info>
          <Info label="Notes">{quotation.notes}</Info>
          <Info label="Branch">{branchName}</Info>
          <Info label="Created">{when(quotation.createdAt, quotation.creator)}</Info>
          <Info label="Modified">{quotation.modifiedAt && format.dateTime(quotation.modifiedAt)}</Info>
          {quotation.confirmedAt && (
            <Info label="Confirmed">
              {when(quotation.confirmedAt, quotation.confirmedBy)}
            </Info>
          )}
        </dl>
      </Card>
    </div>
  )
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words whitespace-pre-line">{children || "-"}</dd>
    </div>
  )
}
