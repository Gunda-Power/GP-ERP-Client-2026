import { zodResolver } from "@hookform/resolvers/zod"
import { CheckIcon, PlusIcon, SaveIcon, TriangleAlertIcon } from "lucide-react"
import { useMemo, useState } from "react"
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
import { Textarea } from "@/components/ui/textarea"
import { newRequestKey } from "@/lib/http"
import { cn } from "@/lib/utils"
import { useCustomers } from "@/pages/Customers/api"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import type { CustomerRow } from "@/pages/Customers/types"
import { invoiceNumberOf, isCancelled } from "@/pages/MoneyDocuments/Invoices/types"
import { fillable, lineAmounts, plainAmount, withCommas } from "@/pages/MoneyDocuments/lineForm"
import { paymentTermsLabels } from "@/pages/MoneyDocuments/Quotations/types"
import type { JobInfo } from "@/pages/MoneyDocuments/RepairInvoices/CreateRepairInvoicePage"
import { useProducts } from "@/pages/Products/api"
import { ProductThumbnail } from "@/pages/Products/ProductPicker"
import { useRepair } from "@/pages/Repairs/api"
import { canQuote } from "@/pages/Repairs/types"
import { useCreateRepairQuotation } from "./api"
import { openQuotationOf, type RepairQuotationFields } from "./types"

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
    quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
    // "" only on a quotation saved without them, which prints "On Delivery" until they are chosen.
    paymentTerms: z.enum(["", "cashOnDelivery", "advancePayment"]),
    // Whether "Valid until" was added; then it needs a date.
    expires: z.boolean(),
    validUntil: z.string(),
    notes: z.string().trim().max(2000, "Up to 2,000 characters"),
    terms: z.string().trim().max(5000, "Up to 5,000 characters"),
    serviceCharge: amount,
    // The repair's spare parts, one line each; only the price can change.
    lines: z.array(z.object({ productId: z.string(), sku: z.string(), title: z.string(), quantity: z.number(), unitPrice: amount })),
  })
  .refine((values) => !values.expires || values.validUntil !== "", { path: ["validUntil"], message: "Choose the date" })
  .refine((values) => !values.expires || values.validUntil >= values.quotationDate, {
    path: ["validUntil"],
    message: "On or after the quotation date",
  })

// The details a quotation may have besides the required ones, each added from "Add more".
const extras = {
  validUntil: { label: "Valid until", hint: "" },
  terms: { label: "Terms", hint: "Kept with the quotation, not printed" },
  notes: { label: "Notes", hint: "Only the team sees these" },
}

export type RepairQuotationValues = z.infer<typeof schema>
type Extra = keyof typeof extras

interface RepairQuotationFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  // Set when editing a saved quotation.
  quotationNumber?: string
  job: JobInfo
  // Nobody has entered the repair's service charge yet, so it is typed here, whoever makes the quotation.
  chargeIsOpen: boolean
  initial: RepairQuotationValues
  // Edit saves only when something changed, or when the repair's spare parts did.
  isEdit?: boolean
  partsChanged?: boolean
  // `priced` says whether the prices or the charge differ from `initial`: sending them makes the server read the spare
  // parts and today's VAT rate again, so an edit leaves them out when they didn't change.
  onSubmit: (fields: RepairQuotationFields, priced: boolean) => void
}

// Opened from a repair in progress or completed (?repairId=), by its Create quotation button.
export function CreateRepairQuotationPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const repairId = searchParams.get("repairId") ?? ""

  const repair = useRepair(repairId)

  const products = useProducts()

  const { data: settings } = useSettings()

  const [requestKey] = useState(newRequestKey)

  const createQuotation = useCreateRepairQuotation(requestKey)

  const back = repairId ? { to: `/repairs/${repairId}`, label: repair.data?.repairNumber ?? "Repair" } : { to: "/repair-quotations", label: "Repair quotations" }

  // Say why before showing a form the server would refuse.
  const open = repair.data && openQuotationOf(repair.data)

  const liveInvoice = repair.data?.invoices.find((invoice) => !isCancelled(invoice.status))

  const blocked = (() => {
    if (!repairId) return <p className="text-sm text-muted-foreground">A repair quotation is made from its repair: open the repair and use Create quotation.</p>
    if (repair.isPending) return <PageLoader />
    if (repair.isError) return <QueryError error={repair.error} />
    if (liveInvoice) {
      return (
        <p className="text-sm text-muted-foreground">
          {repair.data.repairNumber} already has invoice{" "}
          <Link to={`/repair-invoices/${liveInvoice.id}`} className="font-mono text-primary hover:underline">
            {invoiceNumberOf(liveInvoice)}
          </Link>
          , so it can&apos;t be quoted.
        </p>
      )
    }
    if (open) {
      return (
        <p className="text-sm text-muted-foreground">
          {repair.data.repairNumber} already has quotation{" "}
          <Link to={`/repair-quotations/${open.id}`} className="font-mono text-primary hover:underline">
            {open.quotationNumber}
          </Link>
          . Edit it, or cancel it to make another.
        </p>
      )
    }
    if (!canQuote(repair.data.status)) return <p className="text-sm text-muted-foreground">Only a repair in progress or completed can be quoted.</p>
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

  const priceOf = (productId: string) => products.data?.find((product) => product.id === productId)?.price ?? 0

  return (
    <RepairQuotationForm
      title={`Create quotation for repair ${saved.repairNumber}`}
      submitLabel="Create"
      back={back}
      pending={createQuotation.isPending}
      job={{
        repairNumber: saved.repairNumber,
        repairReceivedNoteNumber: note.repairReceivedNoteNumber,
        isNonGp: note.isNonGp,
        typedCustomer: note.customer ? null : { name: note.customerName, phone: note.customerPhone },
        items: note.items,
      }}
      chargeIsOpen={saved.serviceCharge === null}
      initial={{
        // A GP item's owner pays; a non-GP one's customer is picked (or created first).
        customerId: note.customer?.id ?? "",
        // Today in the company's timezone.
        quotationDate: new Date().toLocaleDateString("en-CA", { timeZone: settings?.timezone }),
        paymentTerms: "cashOnDelivery",
        expires: false,
        validUntil: "",
        notes: "",
        terms: "",
        serviceCharge: saved.serviceCharge?.toFixed(2) ?? "",
        lines: saved.parts.map((part) => ({
          productId: part.productId,
          sku: part.product.sku,
          title: part.product.title,
          quantity: part.quantity,
          unitPrice: priceOf(part.productId).toFixed(2),
        })),
      }}
      onSubmit={(fields) =>
        createQuotation.mutate(
          { ...fields, repairId: saved.id },
          { onSuccess: (created) => navigate(`/repair-quotations/${created.id}`, { replace: true }) },
        )
      }
    />
  )
}

// Shared by the create and edit pages, laid out as the quotation itself (QuotationSheet.tsx). The totals here are a
// preview; the server works out the saved ones.
export function RepairQuotationForm({
  title,
  submitLabel,
  back,
  pending,
  quotationNumber,
  job,
  chargeIsOpen,
  initial,
  isEdit = false,
  partsChanged = false,
  onSubmit,
}: RepairQuotationFormProps) {
  const format = useFormat()
  const can = useCan()
  const { data: settings } = useSettings()
  const customers = useCustomers()
  const products = useProducts()
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const form = useForm<RepairQuotationValues>({ resolver: zodResolver(schema), defaultValues: initial })
  const lines = useWatch({ control: form.control, name: "lines" })
  const serviceCharge = useWatch({ control: form.control, name: "serviceCharge" })
  const customerId = useWatch({ control: form.control, name: "customerId" })
  // The optional details show only once added (or when an edited quotation already has them).
  const [visibleExtras, setVisibleExtras] = useState<Set<Extra>>(() => new Set((Object.keys(extras) as Extra[]).filter((key) => initial[key] !== "")))

  // Without it the prices are the server's to keep (the product's, the repair's charge), so they aren't sent: a stale
  // product price in this browser can't then be refused as a change.
  const mayChangePrices = can("REPAIR_QUOTATIONS.CHANGE_PRICES")

  const mayChangeCharge = mayChangePrices || chargeIsOpen

  const vatRate = settings?.vatRate ?? 0

  const customer = customers.data?.find((item) => item.id === customerId)

  // The required details, in the order the form asks for them; the first one missing is highlighted.
  const steps = [
    { label: "Customer", done: customerId !== "" },
    { label: "Service charge", done: serviceCharge !== "" },
  ]

  const next = steps.find((step) => !step.done)?.label

  const hasErrors = Object.keys(form.formState.errors).length > 0

  const saveDisabled = pending || (isEdit && !partsChanged && !form.formState.isDirty)

  // As the repair invoice's form: a part is a line with no discount; the service charge is one more, of quantity 1.
  const amounts = useMemo(() => {
    const line = (price: string, quantity: number) =>
      lineAmounts({ price: Number(price) || 0, quantity: String(quantity), specialPrice: "", discount: "", discountType: "fixed" }, vatRate)
    return { parts: lines.map((each) => line(each.unitPrice, each.quantity)), service: line(serviceCharge, 1) }
  }, [lines, serviceCharge, vatRate])

  const all = [...amounts.parts, amounts.service]

  const sum = (pick: (line: ReturnType<typeof lineAmounts>) => number) => all.reduce((total, line) => total + pick(line), 0)

  const totals: [string, number][] = [
    ["Subtotal", sum((line) => line.subtotal)],
    [`VAT (${vatRate}%)`, sum((line) => line.tax)],
  ]

  const submit = (values: RepairQuotationValues) =>
    onSubmit(
      {
        customerId: values.customerId,
        quotationDate: values.quotationDate,
        validUntil: values.expires ? values.validUntil : null,
        paymentTerms: values.paymentTerms || undefined,
        notes: values.notes || null,
        terms: values.terms || null,
        ...(mayChangeCharge && { serviceCharge: Number(values.serviceCharge) }),
        prices: mayChangePrices ? values.lines.map((line) => ({ productId: line.productId, unitPrice: Number(line.unitPrice) })) : [],
      },
      partsChanged ||
        values.serviceCharge !== initial.serviceCharge ||
        values.lines.some((line, index) => line.unitPrice !== initial.lines[index]?.unitPrice),
    )

  const addExtra = (key: Extra) => {
    setVisibleExtras((current) => new Set(current).add(key))
    if (key === "validUntil") form.setValue("expires", true, { shouldDirty: true })
  }

  // Removing one clears it, so nothing hidden is saved.
  const removeExtra = (key: Extra) => {
    setVisibleExtras((current) => new Set([...current].filter((each) => each !== key)))
    form.setValue(key, "", { shouldDirty: true })
    if (key === "validUntil") {
      form.setValue("expires", false, { shouldDirty: true })
      form.clearErrors("validUntil")
    }
  }

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
        {/* The top bar is outside the <form>; the `form` attribute ties the button to it. */}
        <TopBarButton
          tone="main"
          type="submit"
          form="repair-quotation-form"
          icon={SaveIcon}
          label={pending ? "Saving…" : submitLabel}
          disabled={saveDisabled}
        />
      </TopBarActions>
      <form id="repair-quotation-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-5">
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
        </div>
        {partsChanged && (
          <p className="rounded-md border border-chart-3/40 bg-chart-3/10 px-3 py-2 text-sm">
            The repair&apos;s spare parts changed. The lines below are the parts as they are now: check their prices and save.
          </p>
        )}
        <div className="relative pt-3">
          <div aria-hidden className={cn(backCardClass, "bg-primary")}>
            <div className={backCardFadeClass} />
          </div>
          <Card className={glassCardClass}>
            <div className={glassEdgeClass} />
            <div className="flex flex-col gap-7 p-5 text-sm sm:p-8">
              <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
                <div className="space-y-4">
                  <img src="/document-logo.png" alt={company.name} className="w-48 sm:w-56" />
                  <address className="text-xs leading-relaxed not-italic text-muted-foreground">
                    {company.street}
                    <br />
                    {company.city}, {company.country}
                    <br />
                    {company.phones}
                  </address>
                </div>
                <div className="w-full sm:w-80">
                  <h2 className="mb-3 text-base font-semibold tracking-widest">QUOTATION</h2>
                  <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
                    <dt className="text-muted-foreground">Quotation No</dt>
                    <dd className={cn("text-right", !quotationNumber && "text-muted-foreground")}>{quotationNumber ?? "Given when saved"}</dd>
                    <dt className="text-muted-foreground">
                      Date
                      <RequiredMark />
                    </dt>
                    <dd>
                      <FormField
                        control={form.control}
                        name="quotationDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <Input type="date" aria-label="Date" className={fillable} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </dd>
                    <dt className="text-muted-foreground">Payment terms</dt>
                    <dd>
                      <FormField
                        control={form.control}
                        name="paymentTerms"
                        render={({ field }) => (
                          <FormItem>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl>
                                <SelectTrigger ref={field.ref} aria-label="Payment terms" className={cn(fillable, "w-full")}>
                                  <SelectValue placeholder="On Delivery" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {Object.entries(paymentTermsLabels).map(([value, label]) => (
                                  <SelectItem key={value} value={value}>
                                    {label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </dd>
                    {visibleExtras.has("validUntil") && (
                      <>
                        <dt className="text-muted-foreground">Valid until</dt>
                        <dd className="flex items-start gap-1">
                          <FormField
                            control={form.control}
                            name="validUntil"
                            render={({ field }) => (
                              <FormItem className="flex-1">
                                <FormControl>
                                  <Input type="date" aria-label="Valid until" className={fillable} {...field} />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <RemoveExtra label="Valid until" onClick={() => removeExtra("validUntil")} />
                        </dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Repair No</dt>
                    <dd className="text-right">{job.repairNumber}</dd>
                    <dt className="text-muted-foreground">RRN No</dt>
                    <dd className="text-right">{job.repairReceivedNoteNumber}</dd>
                    <dt className="text-muted-foreground">Customer code</dt>
                    <dd className={cn("text-right", !customer && "text-muted-foreground")}>{customer?.code ?? "—"}</dd>
                  </dl>
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Bill To. {job.isNonGp ? "Bought elsewhere: pick the customer who pays, or create them first." : "Who pays: the item's owner by default."}
                </p>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="customerId"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "gap-3 rounded-lg p-4",
                          customer ? "border-[1.5px] border-foreground/70" : "border-[1.5px] border-dashed border-primary/50 bg-primary/5",
                        )}
                      >
                        {!customer && (
                          <FormLabel className="font-semibold">
                            Customer
                            <RequiredMark />
                          </FormLabel>
                        )}
                        <FormControl>
                          <CustomerPicker
                            ref={field.ref}
                            value={field.value}
                            onChange={field.onChange}
                            className={cn(fillable, customer && "h-auto py-1.5 text-base font-semibold")}
                          />
                        </FormControl>
                        <FormMessage />
                        <CustomerContact customer={customer} />
                      </FormItem>
                    )}
                  />
                  {job.typedCustomer && (
                    <div className="space-y-0.5 rounded-lg border p-4 leading-relaxed">
                      <p className="text-xs text-muted-foreground">On the repair received note</p>
                      <p className="font-medium">{job.typedCustomer.name}</p>
                      {job.typedCustomer.phone && <p className="tabular-nums">{job.typedCustomer.phone}</p>}
                    </div>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[32rem]">
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="w-10 text-center">#</TableHead>
                      <TableHead>Item to repair</TableHead>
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
                  Prices are without VAT. Parts are added and removed on the repair.{" "}
                  {mayChangePrices
                    ? "Enter 0 for what the customer doesn't pay (e.g. under warranty)."
                    : mayChangeCharge
                      ? "The repair has no service charge yet: enter the one to quote."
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
                          <PriceField control={form.control} name="serviceCharge" label="Service charge" locked={!mayChangeCharge} />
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
                  <dd className="border-t pt-2 font-semibold tabular-nums">{format.money(sum((line) => line.total))}</dd>
                </dl>
              </div>
              {(visibleExtras.has("terms") || visibleExtras.has("notes")) && (
                <div className="grid gap-4 border-t pt-6">
                  {(["terms", "notes"] as const)
                    .filter((key) => visibleExtras.has(key))
                    .map((key) => (
                      <FormField
                        key={key}
                        control={form.control}
                        name={key}
                        render={({ field }) => (
                          <FormItem>
                            <div className="flex items-center justify-between">
                              <FormLabel>{extras[key].label}</FormLabel>
                              <RemoveExtra label={extras[key].label} onClick={() => removeExtra(key)} />
                            </div>
                            <FormControl>
                              <Textarea className={fillable} rows={3} placeholder={extras[key].hint} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ))}
                </div>
              )}
              {visibleExtras.size < Object.keys(extras).length && (
                <div className="flex flex-wrap items-center gap-2 border-t pt-5">
                  <span className="mr-1 text-sm text-muted-foreground">Add more:</span>
                  {(Object.keys(extras) as Extra[])
                    .filter((key) => !visibleExtras.has(key))
                    .map((key) => (
                      <Button key={key} type="button" variant="outline" size="sm" className="rounded-full border-dashed" onClick={() => addExtra(key)}>
                        <PlusIcon />
                        {extras[key].label}
                      </Button>
                    ))}
                </div>
              )}
            </div>
          </Card>
        </div>
        {/* Also in the top bar: here it's where someone filling the form from top to bottom ends up. */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {hasErrors && <p className="text-sm text-destructive">Fill in the fields marked in red above.</p>}
          <Button type="submit" variant="positive" size="lg" disabled={saveDisabled}>
            <SaveIcon />
            {pending ? "Saving…" : submitLabel === "Create" ? "Create quotation" : submitLabel}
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
  control: Control<RepairQuotationValues>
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

function RemoveExtra({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" aria-label={`Remove ${label}`} onClick={onClick}>
      Remove
    </Button>
  )
}
