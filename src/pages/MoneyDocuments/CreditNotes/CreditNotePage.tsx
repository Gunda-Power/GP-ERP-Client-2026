import { BanIcon, CheckIcon, PencilIcon, XIcon } from "lucide-react"
import { type ReactNode } from "react"
import { Link, useParams } from "react-router-dom"
import { company } from "@/app/company"
import { useCan } from "@/app/auth"
import { useAddressCountry } from "@/app/countries"
import { useFormat, useSettings } from "@/app/settings"
import { ApprovalHistory } from "@/components/ApprovalHistory"
import { ConfirmButton } from "@/components/ConfirmButton"
import { DetailSkeleton } from "@/components/DetailCard"
import { DocumentLink } from "@/components/DocumentLink"
import { ReasonButton } from "@/components/ReasonButton"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, PdfButtons, TopBarButton } from "@/components/TopBarButton"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { useBranchName, useWarehouseName } from "@/pages/Admin/api"
import { LineBreakdown } from "@/pages/MoneyDocuments/LineBreakdown"
import { fromCents, toCents } from "@/pages/MoneyDocuments/preview"
import { amountInWords } from "@/pages/MoneyDocuments/RepairInvoices/types"
import { ProductThumbnail } from "@/pages/Products/ProductPicker"
import { useApproveCreditNote, useCancelCreditNote, useCreditNote, useRejectCreditNote } from "./api"
import { CreditNoteProgress, CreditNoteStatusLabel } from "./CreditNoteStatus"
import { invoiceNumberOf, isEditable, typeLabels, type CreditNoteStatus } from "./types"

// Same colours as the status progress bar.
const statusBand: Record<CreditNoteStatus, string> = {
  pending: "bg-status-open",
  approved: "bg-status-done",
  rejected: "bg-destructive",
  cancelled: "bg-destructive",
}

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

export function CreditNotePage() {
  const { id = "" } = useParams()
  const can = useCan()
  const format = useFormat()
  const addressCountry = useAddressCountry()
  const { data: settings } = useSettings()
  const { data: note, isPending, isError, error } = useCreditNote(id)
  const branchName = useBranchName(note?.branchId)
  const warehouseName = useWarehouseName(note?.warehouseId)
  const approve = useApproveCreditNote()
  const reject = useRejectCreditNote()
  const cancel = useCancelCreditNote()

  if (isPending || isError) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to="/credit-notes" label="Credit notes" />
        </TopBarActions>
        {isPending ? <DetailSkeleton label="Loading credit note" /> : <QueryError error={error} />}
      </div>
    )
  }

  const { status, creditNoteNumber: number, customer } = note

  const isReturn = note.type === "goodsReturn"

  const address = [customer.houseNumber, customer.street, customer.city, customer.district, addressCountry(customer.country)].filter(Boolean).join(", ")

  // Who did it and when, e.g. "9 Nov 2026, 10:15 by Nimal".
  const when = (at: string | null, by: { name: string } | null) => (at ? `${format.dateTime(at)}${by ? ` by ${by.name}` : ""}` : "")

  // The printed date: the day it was approved, in the company's timezone ("2026-12-29").
  const printedDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: settings?.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(note.approvedAt ?? note.createdAt))

  const info: [string, ReactNode][] = [
    ["Date", format.date(note.approvedAt ?? note.createdAt)],
    ["Credit Note No.", number],
    [
      "Invoice No.",
      <DocumentLink key="invoice" permission="INVOICES.VIEW" to={`/invoices/${note.invoiceId}`}>
        {invoiceNumberOf(note)}
      </DocumentLink>,
    ],
    ["Invoice Date", note.invoice.finalizedAt ? format.date(note.invoice.finalizedAt) : "-"],
    ["Customer Code", customer.code],
  ]

  const totals: [string, number][] = [
    ["Subtotal", note.subtotal],
    ["Discount", -note.discountTotal || 0],
    ["VAT", note.taxTotal],
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <TopBarActions>
        <BackButton to="/credit-notes" label="Credit notes" />
        {status === "pending" && can("CREDIT_NOTES.APPROVE") && (
          <ConfirmButton
            icon={CheckIcon}
            label="Approve"
            primary
            title={`Approve ${number}?`}
            description={`${isReturn ? `Its goods go into stock in ${warehouseName ?? "the warehouse"}, and its` : "Its"} amount comes off today's sales. It can't be changed or cancelled after this.`}
            pending={approve.isPending}
            onConfirm={(close) => approve.mutate(note.id, { onSuccess: close })}
          />
        )}
        {status === "pending" && can("CREDIT_NOTES.REJECT") && (
          <ReasonButton
            icon={XIcon}
            label="Reject"
            title={`Reject ${number}?`}
            description="It goes back to whoever can edit it, who can change it and submit it again."
            destructive
            pending={reject.isPending}
            onConfirm={(reason, close) => reject.mutate({ id: note.id, reason }, { onSuccess: close })}
          />
        )}
        {isEditable(note) && can("CREDIT_NOTES.CANCEL") && (
          <ReasonButton
            icon={BanIcon}
            label="Cancel credit note"
            title={`Cancel ${number}?`}
            description="Nothing has moved yet, so nothing else changes. This can't be undone."
            destructive
            pending={cancel.isPending}
            onConfirm={(reason, close) => cancel.mutate({ id: note.id, reason }, { onSuccess: close })}
          />
        )}
        {isEditable(note) && can("CREDIT_NOTES.EDIT") && (
          <TopBarButton to={`/credit-notes/${note.id}/edit`} icon={PencilIcon} label={status === "rejected" ? "Edit & resubmit" : "Edit"} />
        )}
        {/* The customer gets it only once it counts. */}
        {status === "approved" && (
          <PdfButtons
            fileName={`${number} ${customer.name}.pdf`}
            document={() =>
              import("./CreditNoteDocument").then((module) => (
                <module.CreditNoteDocument note={note} noteDate={printedDate} countryName={addressCountry(customer.country)} />
              ))
            }
          />
        )}
      </TopBarActions>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Credit note {number}</h1>
        <div className="w-full max-w-md">
          <CreditNoteProgress status={status} />
        </div>
      </div>
      <div className="relative pt-3">
        <div aria-hidden className={cn(backCardClass, statusBand[status])}>
          <div className={backCardFadeClass} />
        </div>
        <Card className={glassCardClass}>
          <div className={glassEdgeClass} />
          <div className="flex flex-col gap-6 p-5 text-sm sm:p-8">
            {/* Letterhead, as on the invoice's page: the company and customer on the left, the credit note's details on the right. */}
            <img src="/document-logo.png" alt={company.name} className="w-48 sm:w-60" />
            <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
              <div className="space-y-5">
                <address className="text-xs leading-relaxed not-italic text-muted-foreground">
                  {[company.street, `${company.city}, ${company.country}`, `VAT Registration No: ${company.vatNumber}`, `TIN No: ${company.tin}`, company.phones].map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </address>
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Credit To:</p>
                  <div className="max-w-sm rounded-md border border-foreground/60 px-3 py-2.5 text-xs leading-relaxed">
                    {can("CUSTOMERS.VIEW") ? (
                      <Link to={`/customers/${customer.id}`} className="font-medium text-primary hover:underline">
                        {customer.name}
                      </Link>
                    ) : (
                      <p className="font-medium">{customer.name}</p>
                    )}
                    {address && <p>{address}</p>}
                    {customer.phones.length > 0 && <p>{customer.phones.join(" / ")}</p>}
                    {customer.email && <p>{customer.email}</p>}
                    {customer.vatNumber && <p>VAT No: {customer.vatNumber}</p>}
                  </div>
                </div>
              </div>
              <div className="sm:w-64">
                <h2 className="mb-2 text-base font-semibold tracking-wide">CREDIT NOTE</h2>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                  {info.map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="text-right">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
            {/* Lines. Only this table scrolls sideways on a phone. */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-y text-xs">
                <thead className="border-b font-semibold">
                  <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:text-center">
                    <th className="w-10">#</th>
                    <th className="text-left!">Item Description</th>
                    <th>Image</th>
                    <th>Qty.</th>
                    <th className="text-right!">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {note.items.map((item) => (
                    <tr key={item.id} className="border-b last:border-b-0 [&>td]:px-2 [&>td]:py-3 [&>td]:text-center">
                      <td>{item.lineNo}</td>
                      <td className="text-left! leading-relaxed">
                        {item.description}
                        {item.product && <span className="block text-muted-foreground">{item.product.sku}</span>}
                        {item.serialItems.length > 0 && (
                          <span className="block font-mono">{item.serialItems.map(({ serialItem }) => serialItem.serialNumber).join(", ")}</span>
                        )}
                        <span className="mt-1 block">
                          <LineBreakdown
                            subtotal={item.subtotal}
                            discount={item.discountAmount}
                            taxable={fromCents(toCents(item.lineTotal) - toCents(item.taxAmount))}
                            vatRate={item.taxRate}
                            vat={item.taxAmount}
                            total={item.lineTotal}
                          />
                        </span>
                      </td>
                      <td>
                        <span className="inline-flex justify-center">
                          {item.product && <ProductThumbnail src={item.product.imageUrl} alt={item.description} />}
                        </span>
                      </td>
                      <td className="tabular-nums">{item.quantity || "-"}</td>
                      <td className="text-right! tabular-nums">{format.money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-xs">
              {totals.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-right font-semibold uppercase">{label}</dt>
                  <dd className="text-right tabular-nums">{format.money(value)}</dd>
                </div>
              ))}
              <dt className="border-t pt-2 text-right font-semibold uppercase">Total credited</dt>
              <dd className="border-t pt-2 text-right font-semibold tabular-nums">{format.money(note.grandTotal)}</dd>
            </dl>
            <p className="text-xs">Total amount in words: {amountInWords(note.grandTotal)}</p>
          </div>
        </Card>
      </div>
      {/* What the printed credit note leaves out: for staff. */}
      <Card className="gap-0 p-5 text-sm shadow-card">
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {note.isImported && <Info label="Source">Imported from the old system (read only)</Info>}
          <Info label="Status">
            <CreditNoteStatusLabel status={status} />
          </Info>
          <Info label="Type">{typeLabels[note.type]}</Info>
          {isReturn && !note.isImported && <Info label="Goods come back to">{warehouseName}</Info>}
          <Info label="Reason">{note.reason}</Info>
          <Info label="Invoice total">{format.money(note.invoice.grandTotal)}</Info>
          <Info label="Branch">{branchName}</Info>
          <Info label="Created">{when(note.createdAt, note.creator)}</Info>
          {status === "approved" && <Info label="Approved">{when(note.approvedAt, note.approver)}</Info>}
          {status === "cancelled" && (
            <>
              <Info label="Cancelled">{when(note.cancelledAt, note.canceller)}</Info>
              <Info label="Reason for cancelling">{note.cancelReason}</Info>
            </>
          )}
        </dl>
      </Card>
      {!note.isImported && <ApprovalHistory approvals={note.approvals} />}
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
