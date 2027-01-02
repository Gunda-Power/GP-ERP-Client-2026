import { zodResolver } from "@hookform/resolvers/zod"
import { CheckIcon, SaveIcon, TriangleAlertIcon } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { useForm, useWatch, type Control } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { useCan } from "@/app/auth"
import { company } from "@/app/company"
import { useFormat, useSettings } from "@/app/settings"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, TopBarButton } from "@/components/TopBarButton"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { newRequestKey } from "@/lib/http"
import { cn } from "@/lib/utils"
import { useCustomers } from "@/pages/Customers/api"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import type { CustomerRow } from "@/pages/Customers/types"
import { invoiceNumberOf, isCancelled, paymentDetailsLabels, paymentMethodLabels, paymentMethods, type PaymentMethod } from "@/pages/MoneyDocuments/Invoices/types"
import { useProducts } from "@/pages/Products/api"
import { ProductThumbnail } from "@/pages/Products/ProductPicker"
import { fillable, lineAmounts, plainAmount, withCommas } from "@/pages/MoneyDocuments/lineForm"
import { useRepairQuotation } from "@/pages/MoneyDocuments/RepairQuotations/api"
import { isConfirmed, openQuotationOf, quotationBlocker } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { useRepair } from "@/pages/Repairs/api"
import { canInvoice } from "@/pages/Repairs/types"
import { useCreateRepairInvoice } from "./api"
import { agreedAmounts, type AgreedAmounts, type RepairInvoiceFields } from "./types"

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

// Money as the server stores it: 2 decimals at most. Prices and the service charge are without VAT.
const amount = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount, e.g. 1250.50")

const schema = z
  .object({
    customerId: z.string().min(1, "Choose the customer who pays"),
    paymentMethod: z.enum(["", "cash", "credit", "cheque", "bankTransfer"]),
    paymentDetails: z.string().trim().max(200, "Up to 200 characters"),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the due date"),
    notes: z.string().trim().max(2000, "Up to 2,000 characters"),
    serviceCharge: amount,
    // The repair's spare parts, one line each; only the price can change.
    lines: z.array(z.object({ productId: z.string(), sku: z.string(), title: z.string(), quantity: z.number(), unitPrice: amount })),
  })
  .refine((values) => values.paymentMethod !== "" || isFree(values), { path: ["paymentMethod"], message: "Choose how it was paid" })

// Nothing to pay (0.00): it needs no payment method and no confirmation, as on the server.
const isFree = (values: { serviceCharge: string; lines: { unitPrice: string }[] }) => [values.serviceCharge, ...values.lines.map((line) => line.unitPrice)].every((price) => Number(price) === 0)

export type RepairInvoiceValues = z.infer<typeof schema>

// What the form shows of the repair job it bills.
export interface JobInfo {
  repairNumber: string
  repairReceivedNoteNumber: string
  isNonGp: boolean
  // A non-GP note's typed customer, to find or create the matching customer.
  typedCustomer: { name: string | null; phone: string | null } | null
  items: { model: string; serialNumber: string | null }[]
}

// The quotation an invoice is made from: what the customer agreed is shown, not typed.
interface AgreedQuotation {
  quotationNumber: string
  customer: { code: string; name: string }
  amounts: AgreedAmounts
  // The payment methods that fit its confirmation; on a saved draft any.
  paymentMethods: PaymentMethod[]
  // Its invoice starts confirmed; a free one has nothing to confirm.
  isConfirmed: boolean
}

interface RepairInvoiceFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  job: JobInfo
  initial: RepairInvoiceValues
  // Edit saves only when something changed.
  isEdit?: boolean
  agreed?: AgreedQuotation
  // The customer and the prices are left out when `agreed`.
  onSubmit: (fields: Partial<RepairInvoiceFields>) => void
}

// Opened from a completed repair (?repairId=), by its Create invoice button, or from its quotation. The user can also view
// repairs. While the repair has an open quotation, the invoice is made from it.
export function CreateRepairInvoicePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const repairId = searchParams.get("repairId") ?? ""

  const repair = useRepair(repairId)

  const openQuotation = repair.data && openQuotationOf(repair.data)

  const quotation = useRepairQuotation(openQuotation ? String(openQuotation.id) : "")

  const products = useProducts()

  const { data: settings } = useSettings()

  const [requestKey] = useState(newRequestKey)

  const createInvoice = useCreateRepairInvoice(requestKey)

  const back = repairId ? { to: `/repairs/${repairId}`, label: repair.data?.repairNumber ?? "Repair" } : { to: "/repair-invoices", label: "Repair invoices" }

  // Say why before showing a form the server would refuse.
  const live = repair.data?.invoices.find((invoice) => !isCancelled(invoice.status))

  const blocked = (() => {
    if (!repairId) return <p className="text-sm text-muted-foreground">A repair invoice is made from its repair: open the completed repair and use Create invoice.</p>
    if (repair.isPending) return <PageLoader />
    if (repair.isError) return <QueryError error={repair.error} />
    if (live) {
      return (
        <p className="text-sm text-muted-foreground">
          {repair.data.repairNumber} already has invoice{" "}
          <Link to={`/repair-invoices/${live.id}`} className="font-mono text-primary hover:underline">
            {invoiceNumberOf(live)}
          </Link>
          . A repair has one invoice: cancel it to make another.
        </p>
      )
    }
    if (!canInvoice(repair.data.status)) return <p className="text-sm text-muted-foreground">A repair is invoiced once it is completed.</p>
    if (openQuotation) {
      const notYet =
        quotationBlocker(openQuotation) ??
        (quotation.data?.partsChanged ? `The repair's spare parts changed after it was quoted: ${isConfirmed(openQuotation.status) ? "undo the quotation's confirmation and update it" : "update the quotation"} first.` : null)
      if (notYet) {
        return (
          <p className="text-sm text-muted-foreground">
            {repair.data.repairNumber} has quotation{" "}
            <Link to={`/repair-quotations/${openQuotation.id}`} className="font-mono text-primary hover:underline">
              {openQuotation.quotationNumber}
            </Link>
            , and its invoice is made from it. {notYet}
          </p>
        )
      }
      if (quotation.isPending) return <PageLoader />
      if (quotation.isError) return <QueryError error={quotation.error} />
    }
    return null
  })()

  if (blocked || !repair.data) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        {blocked}
      </div>
    )
  }

  const saved = repair.data

  const note = saved.repairReceivedNote

  const quoted = openQuotation && quotation.data

  const priceOf = (productId: string) => products.data?.find((product) => product.id === productId)?.price ?? 0

  return (
    <RepairInvoiceForm
      title={quoted ? `Create invoice from quotation ${quoted.quotationNumber}` : `Create invoice for repair ${saved.repairNumber}`}
      submitLabel="Create"
      back={back}
      pending={createInvoice.isPending}
      job={{
        repairNumber: saved.repairNumber,
        repairReceivedNoteNumber: note.repairReceivedNoteNumber,
        isNonGp: note.isNonGp,
        typedCustomer: note.customer ? null : { name: note.customerName, phone: note.customerPhone },
        items: note.items,
      }}
      agreed={
        quoted && {
          quotationNumber: quoted.quotationNumber,
          customer: quoted.customer,
          amounts: agreedAmounts(quoted),
          paymentMethods: quoted.status === "creditConfirmed" ? ["credit"] : ["cash", "cheque", "bankTransfer"],
          isConfirmed: quoted.grandTotal !== 0,
        }
      }
      initial={{
        // A GP item's owner pays; a non-GP one's customer is picked (or created first).
        customerId: quoted?.customerId ?? note.customer?.id ?? "",
        paymentMethod: quoted?.status === "creditConfirmed" ? "credit" : "",
        paymentDetails: "",
        // Today in the company's timezone.
        dueDate: new Date().toLocaleDateString("en-CA", { timeZone: settings?.timezone }),
        notes: "",
        serviceCharge: (quoted ? (quoted.serviceCharge ?? 0) : (saved.serviceCharge ?? 0)).toFixed(2),
        // As quoted, or each part at its product's price; 0 for a warranty repair is typed in.
        lines: quoted
          ? quoted.items.map((item) => ({
              productId: item.productId,
              sku: item.product.sku,
              title: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice.toFixed(2),
            }))
          : saved.parts.map((part) => ({
              productId: part.productId,
              sku: part.product.sku,
              title: part.product.title,
              quantity: part.quantity,
              unitPrice: priceOf(part.productId).toFixed(2),
            })),
      }}
      onSubmit={(fields) =>
        createInvoice.mutate({ ...fields, repairId: saved.id, quotationId: quoted?.id }, { onSuccess: (created) => navigate(`/repair-invoices/${created.id}`, { replace: true }) })
      }
    />
  )
}

// Shared by the create and edit pages, laid out as the invoice itself (RepairInvoicePage.tsx). Saves a draft (made from a
// quotation: confirmed as the quotation was), finalized once paid. The totals here are a preview; the server works out the
// saved ones. An `agreed` invoice shows the saved figures of its quotation instead.
export function RepairInvoiceForm({ title, submitLabel, back, pending, job, initial, isEdit = false, agreed, onSubmit }: RepairInvoiceFormProps) {
  const format = useFormat()
  const can = useCan()
  const { data: settings } = useSettings()
  const customers = useCustomers()
  const products = useProducts()
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const form = useForm<RepairInvoiceValues>({ resolver: zodResolver(schema), defaultValues: initial })
  const customerId = useWatch({ control: form.control, name: "customerId" })
  const paymentMethod = useWatch({ control: form.control, name: "paymentMethod" })
  const lines = useWatch({ control: form.control, name: "lines" })
  const serviceCharge = useWatch({ control: form.control, name: "serviceCharge" })

  // Without it the prices are the server's to keep (the product's, the repair's charge), so they aren't sent: a stale
  // product price in this browser can't then be refused as a change (plan D27).
  const mayChangePrices = can("REPAIR_INVOICES.CHANGE_PRICES") && !agreed

  const vatRate = agreed?.amounts.vatRate ?? settings?.vatRate ?? 0

  const detailsLabel = paymentMethod ? paymentDetailsLabels[paymentMethod] : undefined

  // A quoted invoice's customer is the quotation's: it isn't picked here.
  const fixedCustomer = agreed?.customer

  const customer = customers.data?.find((item) => item.id === customerId)

  // A part is a line with no discount; the service charge is one more, of quantity 1 (the server's sums, the same way).
  const amounts = useMemo(() => {
    if (agreed) return agreed.amounts
    const line = (price: string, quantity: number) =>
      lineAmounts({ price: Number(price) || 0, quantity: String(quantity), specialPrice: "", discount: "", discountType: "fixed" }, vatRate)
    return { parts: lines.map((each) => line(each.unitPrice, each.quantity)), service: line(serviceCharge, 1) }
  }, [agreed, lines, serviceCharge, vatRate])

  const free = isFree({ serviceCharge, lines })

  const all = [...amounts.parts, amounts.service]

  const sum = (pick: (line: AgreedAmounts["service"]) => number) => all.reduce((total, line) => total + pick(line), 0)

  const figures = agreed?.amounts.totals ?? { subtotal: sum((line) => line.subtotal), tax: sum((line) => line.tax), total: sum((line) => line.total) }

  const totals: [string, number][] = [
    ["Subtotal", figures.subtotal],
    [`VAT (${vatRate}%)`, figures.tax],
  ]

  // The required details, in the order the form asks for them; the first one missing is highlighted.
  const steps = [
    { label: "Customer", done: customerId !== "" },
    { label: "Payment method", done: paymentMethod !== "" || free },
  ]

  const next = steps.find((step) => !step.done)?.label

  const hasErrors = Object.keys(form.formState.errors).length > 0

  const saveDisabled = pending || (isEdit && !form.formState.isDirty)

  const submit = (values: RepairInvoiceValues) =>
    onSubmit({
      ...(!agreed && { customerId: values.customerId }),
      paymentMethod: values.paymentMethod || null,
      paymentDetails: (values.paymentMethod && paymentDetailsLabels[values.paymentMethod] && values.paymentDetails) || null,
      dueDate: values.dueDate,
      notes: values.notes || null,
      ...(mayChangePrices && {
        serviceCharge: Number(values.serviceCharge),
        prices: values.lines.map((line) => ({ productId: line.productId, unitPrice: Number(line.unitPrice) })),
      }),
    })

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
        {/* The top bar is outside the <form>; the `form` attribute ties the button to it. */}
        <TopBarButton
          tone="main"
          type="submit"
          form="repair-invoice-form"
          icon={SaveIcon}
          label={pending ? "Saving…" : submitLabel}
          disabled={saveDisabled}
        />
      </TopBarActions>
      <form id="repair-invoice-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Required details">
            {steps.map((step, index) => (
              <li key={step.label} className="flex items-center gap-2">
                {index > 0 && <span className="h-px w-6 bg-border" aria-hidden />}
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full text-xs font-semibold",
                    step.done
                      ? "bg-status-confirmed text-background"
                      : step.label === next
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {step.done ? <CheckIcon className="size-3" /> : index + 1}
                </span>
                <span className={cn(step.label === next ? "font-semibold" : !step.done && "text-muted-foreground")}>
                  {step.label}
                  <span className="sr-only">{step.done ? ", done" : ", to do"}</span>
                </span>
              </li>
            ))}
          </ol>
          {agreed && (
            <p className="text-sm text-muted-foreground">
              The customer, the prices and the service charge are the ones agreed on quotation {agreed.quotationNumber}, so they can&apos;t be changed here.
              {!isEdit && agreed.isConfirmed && " Its confirmation comes with it: nobody confirms the same payment again."}
            </p>
          )}
        </div>
        <div className="relative pt-3">
          <div aria-hidden className={cn(backCardClass, "bg-primary")}>
            <div className={backCardFadeClass} />
          </div>
          <Card className={glassCardClass}>
            <div className={glassEdgeClass} />
            <div className="flex flex-col gap-6 p-5 text-sm sm:p-8">
              <img src="/invoice-logo.png" alt={company.name} className="w-56 sm:w-72" />
              <h2 className="text-center text-base font-semibold tracking-widest">DRAFT INVOICE</h2>
              <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <SheetRow label="Date of Invoice" boxed>
                  <span className="text-muted-foreground">Set when finalized</span>
                </SheetRow>
                <SheetRow label="Tax Invoice No." boxed>
                  <span className="text-muted-foreground">Given when finalized</span>
                </SheetRow>
              </div>
              <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <div className="space-y-0.5 rounded-md border border-foreground/60 p-3 leading-relaxed">
                  <p className="mb-2 text-xs text-muted-foreground">Supplier’s TIN: {company.tin}</p>
                  <p className="font-semibold">{company.legalName}</p>
                  <p>
                    {company.street}, {company.city}, {company.country}
                  </p>
                  <p>{company.phones}</p>
                  <p>{company.email}</p>
                </div>
                <div className="space-y-2 rounded-md border border-foreground/60 p-3">
                  {fixedCustomer ? (
                    <>
                      <p className="text-xs text-muted-foreground">Customer</p>
                      <p className="font-semibold">{fixedCustomer.name}</p>
                    </>
                  ) : (
                    <FormField
                      control={form.control}
                      name="customerId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-normal text-muted-foreground">
                            Customer
                            <RequiredMark />
                          </FormLabel>
                          <FormControl>
                            <CustomerPicker
                              ref={field.ref}
                              value={field.value}
                              onChange={field.onChange}
                              className={cn(fillable, customer && "h-auto py-1.5 font-semibold", next === "Customer" && "ring-3 ring-primary/30")}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                  <CustomerContact customer={customer} />
                  {!fixedCustomer && (
                    <p className="text-xs text-muted-foreground">
                      {job.isNonGp ? "Bought elsewhere: pick the customer who pays, or create them first." : "Who pays: the item's owner by default."}
                    </p>
                  )}
                  {job.typedCustomer && (
                    <div className="border-t pt-2 leading-relaxed">
                      <p className="text-xs text-muted-foreground">On the repair received note</p>
                      <p className="font-medium">{job.typedCustomer.name}</p>
                      {job.typedCustomer.phone && <p className="tabular-nums">{job.typedCustomer.phone}</p>}
                    </div>
                  )}
                </div>
              </div>
              <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <SheetRow label="Date of Delivery" required boxed>
                  <FormField
                    control={form.control}
                    name="dueDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <Input type="date" aria-label="Date of Delivery" className={fillable} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </SheetRow>
                <SheetRow label="Place of Supply" boxed>
                  {company.placeOfSupply}
                </SheetRow>
              </div>
              <div className="space-y-3 rounded-md border border-foreground/60 p-3">
                <p className="font-medium">Additional Information</p>
                <div className="grid items-start gap-x-10 gap-y-2 sm:grid-cols-2">
                  <SheetRow label="Customer Code">
                    <span className={cn(!customer && "text-muted-foreground")}>{customer?.code ?? fixedCustomer?.code ?? "—"}</span>
                  </SheetRow>
                  <SheetRow label="Invoice Type">Repair</SheetRow>
                  <SheetRow label="Repair Ref.">{job.repairNumber}</SheetRow>
                  <SheetRow label="RRN Ref.">{job.repairReceivedNoteNumber}</SheetRow>
                  {/* The payment details sit right under the method they belong to. */}
                  <div className="space-y-2">
                    <SheetRow label="Mode of Payment" required={!free}>
                      <FormField
                        control={form.control}
                        name="paymentMethod"
                        render={({ field }) => (
                          <FormItem>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl>
                                <SelectTrigger
                                  ref={field.ref}
                                  aria-label="Mode of Payment"
                                  className={cn(fillable, "w-full", next === "Payment method" && "ring-3 ring-primary/30")}
                                >
                                  <SelectValue placeholder="Choose how it was paid" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {(agreed?.paymentMethods ?? paymentMethods).map((method) => (
                                  <SelectItem key={method} value={method}>
                                    {paymentMethodLabels[method]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </SheetRow>
                    {detailsLabel && (
                      <SheetRow label={detailsLabel}>
                        <FormField
                          control={form.control}
                          name="paymentDetails"
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <Input
                                  aria-label={detailsLabel}
                                  className={fillable}
                                  placeholder={paymentMethod === "cheque" ? "e.g. 123456 - ABC Bank" : "e.g. ABC Bank"}
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </SheetRow>
                    )}
                  </div>
                  {free && <p className="text-xs text-muted-foreground">It is free, so there is nothing to pay.</p>}
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[32rem]">
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="w-10 text-center">#</TableHead>
                      <TableHead>Item repaired</TableHead>
                      <TableHead>Serial number</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {job.items.map((item, index) => (
                      <TableRow key={index}>
                        <TableCell className="text-center text-muted-foreground">{index + 1}</TableCell>
                        <TableCell className="whitespace-normal">{item.model}</TableCell>
                        <TableCell className="font-mono">{item.serialNumber ?? "N/A"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div>
                <p className="mb-1 font-semibold">Spare parts and service charge</p>
                <p className="mb-3 text-xs text-muted-foreground">
                  Prices are without VAT.{" "}
                  {agreed
                    ? `As agreed on quotation ${agreed.quotationNumber}.`
                    : mayChangePrices
                      ? "Enter 0 for what the customer doesn't pay (e.g. under warranty)."
                      : "Each part at its product's price and the repair's charge: only someone allowed to change prices can change them."}
                </p>
                <div className="overflow-x-auto">
                  <Table className="min-w-[48rem]">
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="w-10 text-center">#</TableHead>
                        <TableHead>Item description</TableHead>
                        <TableHead className="text-center">Image</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Unit price</TableHead>
                        <TableHead className="text-right">VAT ({vatRate}%)</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {initial.lines.map((line, index) => (
                        <TableRow key={line.productId} className="align-top [&>td]:py-3">
                          <TableCell className="pt-5 text-center text-muted-foreground">{index + 1}</TableCell>
                          <TableCell className="max-w-72 whitespace-normal">
                            <p className="font-medium">{line.title}</p>
                            <p className="font-mono text-xs text-muted-foreground">{line.sku}</p>
                          </TableCell>
                          <TableCell>
                            <span className="flex justify-center">
                              <ProductThumbnail src={productsById.get(line.productId)?.imageUrl ?? null} alt={line.title} />
                            </span>
                          </TableCell>
                          <TableCell className="pt-5 text-right tabular-nums">{line.quantity}</TableCell>
                          <TableCell>
                            <PriceField control={form.control} name={`lines.${index}.unitPrice`} label={`Unit price of ${line.sku}`} locked={!mayChangePrices} />
                          </TableCell>
                          <TableCell className="pt-5 text-right tabular-nums">{format.money(amounts.parts[index]?.tax ?? 0)}</TableCell>
                          <TableCell className="pt-5 text-right font-medium tabular-nums">{format.money(amounts.parts[index]?.total ?? 0)}</TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="align-top [&>td]:py-3">
                        <TableCell className="pt-5 text-center text-muted-foreground">{initial.lines.length + 1}</TableCell>
                        <TableCell className="pt-5 font-medium">
                          Service charge
                          <RequiredMark />
                        </TableCell>
                        <TableCell />
                        <TableCell className="pt-5 text-right tabular-nums">1</TableCell>
                        <TableCell>
                          <PriceField control={form.control} name="serviceCharge" label="Service charge" locked={!mayChangePrices} />
                        </TableCell>
                        <TableCell className="pt-5 text-right tabular-nums">{format.money(amounts.service.tax)}</TableCell>
                        <TableCell className="pt-5 text-right font-medium tabular-nums">{format.money(amounts.service.total)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
                <dl className="mt-4 ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 text-right text-sm">
                  {totals.map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
                      <dd className="tabular-nums">{format.money(value)}</dd>
                    </div>
                  ))}
                  <dt className="border-t pt-2 font-semibold uppercase">Total</dt>
                  <dd className="border-t pt-2 font-semibold tabular-nums">{format.money(figures.total)}</dd>
                </dl>
              </div>
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem className="border-t pt-6">
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Input className={fillable} placeholder="Only the team sees these" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </Card>
        </div>
        {/* Also in the top bar: here it's where someone filling the form from top to bottom ends up. */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {hasErrors && <p className="text-sm text-destructive">Fill in the fields marked in red above.</p>}
          <Button type="submit" variant="positive" size="lg" disabled={saveDisabled}>
            <SaveIcon />
            {pending ? "Saving…" : submitLabel === "Create" ? "Create invoice" : submitLabel}
          </Button>
        </div>
      </form>
    </Form>
  )
}

// A price without VAT: typed by someone allowed to change it, shown as it is to the others.
function PriceField({
  control,
  name,
  label,
  locked,
}: {
  control: Control<RepairInvoiceValues>
  name: "serviceCharge" | `lines.${number}.unitPrice`
  label: string
  locked: boolean
}) {
  const format = useFormat()

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) =>
        locked ? (
          <p className="text-right tabular-nums">{format.money(Number(field.value))}</p>
        ) : (
          <FormItem className="ml-auto w-36">
            <FormControl>
              <Input
                className={cn(fillable, "text-right")}
                inputMode="decimal"
                placeholder="0.00"
                aria-label={label}
                {...field}
                // The form keeps the plain amount; the box shows it with commas.
                value={withCommas(field.value)}
                onChange={(event) => field.onChange(plainAmount(event.target.value))}
                onFocus={(event) => event.currentTarget.select()}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )
      }
    />
  )
}

// One "Label: value" line of the sheet, as the PDF prints them. boxed: in its own bordered cell, as the PDF's top rows.
function SheetRow({ label, required, boxed, children }: { label: string; required?: boolean; boxed?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid grid-cols-[9rem_1fr] items-center gap-3", boxed && "rounded-md border border-foreground/60 p-3 py-2")}>
      <span className="text-muted-foreground">
        {label}
        {required && <RequiredMark />}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

// The chosen customer's warning and contact details, under the name or the picker.
function CustomerContact({ customer }: { customer: CustomerRow | undefined }) {
  if (!customer) return null

  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")

  return (
    <div className="space-y-0.5 leading-relaxed">
      {customer.isCommissioned && (
        <p className="flex items-center gap-1.5 font-medium text-destructive">
          <TriangleAlertIcon className="size-4" />
          Commissioned customer
        </p>
      )}
      <p>{address || <span className="text-muted-foreground">No address</span>}</p>
      <p>{customer.phones.join(" / ") || <span className="text-muted-foreground">No phone</span>}</p>
      {customer.email && <p>{customer.email}</p>}
    </div>
  )
}
