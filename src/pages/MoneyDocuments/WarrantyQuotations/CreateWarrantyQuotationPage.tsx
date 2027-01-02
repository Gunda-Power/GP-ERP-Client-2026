import { zodResolver } from "@hookform/resolvers/zod"
import { CheckIcon, PlusIcon, SaveIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { company } from "@/app/company"
import { useCan } from "@/app/auth"
import { useFormat, useSettings } from "@/app/settings"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, TopBarButton } from "@/components/TopBarButton"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { newRequestKey } from "@/lib/http"
import { cn } from "@/lib/utils"
import { useCustomers } from "@/pages/Customers/api"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import type { CustomerRow } from "@/pages/Customers/types"
import { invoiceNumberOf } from "@/pages/MoneyDocuments/Invoices/types"
import { fillable, lineAmounts, plainAmount, quantityText, withCommas } from "@/pages/MoneyDocuments/lineForm"
import { openQuotationOf } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { paymentTermsLabels } from "@/pages/MoneyDocuments/Quotations/types"
import type { ClaimInfo } from "@/pages/MoneyDocuments/WarrantyInvoices/CreateWarrantyInvoicePage"
import { dayIn } from "@/pages/MoneyDocuments/WarrantyInvoices/types"
import { useProducts } from "@/pages/Products/api"
import { ProductPickerDialog, ProductThumbnail } from "@/pages/Products/ProductPicker"
import type { ProductRow } from "@/pages/Products/types"
import { useTroubleshoot } from "@/pages/Troubleshoots/api"
import { allows, liveInvoiceOf } from "@/pages/Troubleshoots/types"
import { useCreateWarrantyQuotation } from "./api"
import type { QuotedReplacement, WarrantyQuotationFields } from "./types"

/** The lines as the API takes them. */
const quotedLines = (lines: WarrantyQuotationValues["lines"]): QuotedReplacement[] =>
  lines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity) }))

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

// Money as the server stores it: 2 decimals at most. The fee is without VAT.
const amount = /^\d{1,12}(\.\d{1,2})?$/

const schema = z
  .object({
    customerId: z.string().min(1, "Choose the customer who gets the replacement"),
    quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
    // "" only on a quotation saved without them, which prints "On Delivery" until they are chosen.
    paymentTerms: z.enum(["", "cashOnDelivery", "advancePayment"]),
    // Whether "Valid until" was added; then it needs a date.
    expires: z.boolean(),
    validUntil: z.string(),
    notes: z.string().trim().max(2000, "Up to 2,000 characters"),
    terms: z.string().trim().max(5000, "Up to 5,000 characters"),
    // "" for no fee.
    fee: z
      .string()
      .trim()
      .refine((fee) => fee === "" || (amount.test(fee) && Number(fee) > 0), "Enter an amount above 0, e.g. 2500, or leave it empty for no fee"),
    addVat: z.boolean(),
    lines: z
      .array(
        z
          .object({ productId: z.string(), sku: z.string(), title: z.string(), quantity: quantityText, soldInFractions: z.boolean() })
          .superRefine((line, ctx) => {
            const quantity = Number(line.quantity)
            const at = (message: string) => ctx.addIssue({ code: "custom", path: ["quantity"], message })
            if (!line.soldInFractions && !Number.isInteger(quantity)) at("Sold in whole units")
            if (quantity <= 0 || quantity > 100) at("Up to 100")
          }),
      )
      .min(1, "Add the replacement product"),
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

export type WarrantyQuotationValues = z.infer<typeof schema>
type Extra = keyof typeof extras

interface WarrantyQuotationFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  // Set when editing a saved quotation.
  quotationNumber?: string
  claim: Omit<ClaimInfo, "faultyWarrantyEndsAt">
  initial: WarrantyQuotationValues
  // Edit saves only when something changed.
  isEdit?: boolean
  // `changed` says whether the lines and the fee differ from `initial`: the server replaces lines and reprices the fee
  // (at today's VAT rate) only when they are sent, so an edit leaves them out when they didn't change.
  onSubmit: (fields: WarrantyQuotationFields, changed: { lines: boolean; fee: boolean }) => void
}

// Opened from a troubleshoot confirmed for replacement (?troubleshootId=), by its Create quotation button.
export function CreateWarrantyQuotationPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const troubleshootId = searchParams.get("troubleshootId") ?? ""

  const claim = useTroubleshoot(troubleshootId)
  const products = useProducts()
  const { data: settings } = useSettings()
  const [requestKey] = useState(newRequestKey)
  const createQuotation = useCreateWarrantyQuotation(requestKey)

  const back = troubleshootId
    ? { to: `/troubleshoots/${troubleshootId}`, label: claim.data?.troubleshootNumber ?? "Troubleshoot" }
    : { to: "/warranty-quotations", label: "Warranty quotations" }

  // Say why before showing a form the server would refuse.
  const liveInvoice = claim.data && liveInvoiceOf(claim.data)

  const open = claim.data && openQuotationOf(claim.data)

  const blocked = (() => {
    if (!troubleshootId) {
      return <p className="text-sm text-muted-foreground">A warranty quotation is made from its troubleshoot: open the confirmed claim and use Create quotation.</p>
    }
    if (claim.isPending) return <PageLoader />
    if (claim.isError) return <QueryError error={claim.error} />
    if (liveInvoice) {
      return (
        <p className="text-sm text-muted-foreground">
          {claim.data.troubleshootNumber} already has warranty invoice{" "}
          <Link to={`/warranty-invoices/${liveInvoice.id}`} className="font-mono text-primary hover:underline">
            {invoiceNumberOf(liveInvoice)}
          </Link>
          , so it can&apos;t be quoted.
        </p>
      )
    }
    if (open) {
      return (
        <p className="text-sm text-muted-foreground">
          {claim.data.troubleshootNumber} already has quotation{" "}
          <Link to={`/warranty-quotations/${open.id}`} className="font-mono text-primary hover:underline">
            {open.quotationNumber}
          </Link>
          . Edit it, or cancel it to make another.
        </p>
      )
    }
    if (!allows("createInvoice", claim.data.status)) {
      return <p className="text-sm text-muted-foreground">A warranty claim is quoted once the replacement is confirmed, until it is invoiced or cancelled.</p>
    }
    return null
  })()

  if (blocked || !claim.data) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        {blocked}
      </div>
    )
  }

  const saved = claim.data

  const faultyProduct = products.data?.find((product) => product.id === saved.productId && !product.isDeleted)

  return (
    <WarrantyQuotationForm
      title={`Create quotation for ${saved.troubleshootNumber}`}
      submitLabel="Create"
      back={back}
      pending={createQuotation.isPending}
      claim={{
        troubleshootNumber: saved.troubleshootNumber,
        isNonGp: saved.isNonGp,
        customer: saved.customer,
        typedCustomer: saved.customer ? null : { name: saved.customerName, phone: saved.customerPhone, email: saved.customerEmail },
        model: saved.model,
        serialNumber: saved.serialNumber,
        oldInvoiceNumber: saved.oldInvoiceNumber,
        soldOn: saved.oldInvoiceFinalizedAt && dayIn(saved.oldInvoiceFinalizedAt, settings?.timezone),
      }}
      initial={{
        customerId: saved.customer?.id ?? "",
        quotationDate: dayIn(new Date().toISOString(), settings?.timezone),
        paymentTerms: "cashOnDelivery",
        expires: false,
        validUntil: "",
        notes: "",
        terms: "",
        fee: saved.fee === null ? "" : saved.fee.toFixed(2),
        addVat: true,
        // The faulty unit's own product, one unit, by default.
        lines: faultyProduct ? [{ productId: faultyProduct.id, sku: faultyProduct.sku, title: faultyProduct.title, quantity: "1", soldInFractions: faultyProduct.soldInFractions }] : [],
      }}
      onSubmit={(fields) =>
        createQuotation.mutate(
          { ...fields, troubleshootId: saved.id },
          { onSuccess: (created) => navigate(`/warranty-quotations/${created.id}`, { replace: true }) },
        )
      }
    />
  )
}

// Shared by the create and edit pages, laid out as the quotation itself (../RepairQuotations/QuotationSheet.tsx). The
// totals here are a preview; the server works out the saved ones.
export function WarrantyQuotationForm({
  title,
  submitLabel,
  back,
  pending,
  quotationNumber,
  claim,
  initial,
  isEdit = false,
  onSubmit,
}: WarrantyQuotationFormProps) {
  const format = useFormat()
  const can = useCan()
  const { data: settings } = useSettings()
  const customers = useCustomers()
  const products = useProducts()
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const form = useForm<WarrantyQuotationValues>({ resolver: zodResolver(schema), defaultValues: initial })
  const lines = useFieldArray({ control: form.control, name: "lines" })
  const lineValues = useWatch({ control: form.control, name: "lines" })
  const customerId = useWatch({ control: form.control, name: "customerId" })
  const fee = useWatch({ control: form.control, name: "fee" })
  const addVat = useWatch({ control: form.control, name: "addVat" })
  const [pickerOpen, setPickerOpen] = useState(false)
  // The optional details show only once added (or when an edited quotation already has them).
  const [visibleExtras, setVisibleExtras] = useState<Set<Extra>>(() => new Set((Object.keys(extras) as Extra[]).filter((key) => initial[key] !== "")))

  // The fee and its VAT are the troubleshoot's unless the user may change them (the server checks it too).
  const mayChangeFee = can("WARRANTY_QUOTATIONS.CHANGE_FEE")

  const vatRate = settings?.vatRate ?? 0

  // As the warranty invoice's form: the replacement lines are 0.00, the fee is a charge of quantity 1.
  const feeRate = addVat ? vatRate : 0

  const charge = lineAmounts({ price: Number(fee) || 0, quantity: "1", specialPrice: "", discount: "", discountType: "fixed" }, feeRate)

  const customer = customers.data?.find((item) => item.id === customerId)

  // The required details, in the order the form asks for them; the first one missing is highlighted.
  const steps = [
    { label: "Customer", done: customerId !== "" },
    { label: "Replacement product", done: lineValues.length > 0 },
  ]

  const next = steps.find((step) => !step.done)?.label

  const linesError = form.formState.errors.lines?.message ?? form.formState.errors.lines?.root?.message

  const hasErrors = Object.keys(form.formState.errors).length > 0

  const saveDisabled = pending || (isEdit && !form.formState.isDirty)

  // A product appears once; change its quantity instead of adding it again.
  const addLine = (product: ProductRow) => {
    if (lineValues.some((line) => line.productId === product.id)) return
    lines.append({ productId: product.id, sku: product.sku, title: product.title, quantity: "1", soldInFractions: product.soldInFractions })
  }

  const submit = (values: WarrantyQuotationValues) =>
    onSubmit(
      {
        customerId: values.customerId,
        quotationDate: values.quotationDate,
        validUntil: values.expires ? values.validUntil : null,
        paymentTerms: values.paymentTerms || undefined,
        notes: values.notes || null,
        terms: values.terms || null,
        fee: values.fee === "" ? null : Number(values.fee),
        addVat: values.addVat,
        lines: quotedLines(values.lines),
      },
      {
        lines: JSON.stringify(quotedLines(values.lines)) !== JSON.stringify(quotedLines(initial.lines)),
        fee: values.fee !== initial.fee || values.addVat !== initial.addVat,
      },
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
          form="warranty-quotation-form"
          icon={SaveIcon}
          label={pending ? "Saving…" : submitLabel}
          disabled={saveDisabled}
        />
      </TopBarActions>
      <form id="warranty-quotation-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-5">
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
                    <dt className="text-muted-foreground">Troubleshoot No</dt>
                    <dd className="text-right">{claim.troubleshootNumber}</dd>
                    <dt className="text-muted-foreground">Customer code</dt>
                    <dd className={cn("text-right", !customer && "text-muted-foreground")}>{customer?.code ?? "—"}</dd>
                  </dl>
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Bill To. {claim.customer ? "The replacement goes to the customer the unit was sold to." : "Bought elsewhere: pick the customer, or create them first."}
                </p>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  {claim.customer ? (
                    <div className="space-y-1 rounded-lg border-[1.5px] border-foreground/70 p-4">
                      <p className="text-base font-semibold">{claim.customer.name}</p>
                      <CustomerContact customer={customer} />
                    </div>
                  ) : (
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
                  )}
                  {!claim.customer && claim.typedCustomer && (
                    <div className="space-y-0.5 rounded-lg border p-4 leading-relaxed">
                      <p className="text-xs text-muted-foreground">On the troubleshoot</p>
                      <p className="font-medium">{claim.typedCustomer.name}</p>
                      {claim.typedCustomer.phone && <p className="tabular-nums">{claim.typedCustomer.phone}</p>}
                      {claim.typedCustomer.email && <p>{claim.typedCustomer.email}</p>}
                    </div>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[32rem]">
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Faulty unit</TableHead>
                      <TableHead>Serial number</TableHead>
                      <TableHead>Sold on</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="whitespace-normal">{claim.model}</TableCell>
                      <TableCell className="font-mono">{claim.serialNumber ?? "N/A"}</TableCell>
                      <TableCell>{claim.oldInvoiceNumber ? `${claim.oldInvoiceNumber}${claim.soldOn ? `, ${format.date(claim.soldOn)}` : ""}` : `Not sold by ${company.name}`}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              <div>
                <p className="mb-1 font-semibold">
                  Replacement
                  <RequiredMark />
                </p>
                <p className="mb-3 text-xs text-muted-foreground">What the customer gets, at no charge. The warranty of each new unit is chosen on the invoice.</p>
                {lines.fields.length > 0 && (
                  <div className="overflow-x-auto">
                    <Table className="min-w-[44rem]">
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          <TableHead className="w-10 text-center">#</TableHead>
                          <TableHead>Item description</TableHead>
                          <TableHead className="text-center">Image</TableHead>
                          <TableHead>Qty</TableHead>
                          <TableHead className="text-right">Unit price</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {lines.fields.map((line, index) => {
                          const product = productsById.get(line.productId)
                          return (
                            <TableRow key={line.id} className="align-top [&>td]:py-3">
                              <TableCell className="pt-5 text-center text-muted-foreground">{index + 1}</TableCell>
                              <TableCell className="max-w-72 whitespace-normal">
                                <p className="font-medium">{line.title}</p>
                                <p className="font-mono text-xs text-muted-foreground">{line.sku}</p>
                              </TableCell>
                              <TableCell>
                                <span className="flex justify-center">
                                  <ProductThumbnail src={product?.imageUrl ?? null} alt={line.title} />
                                </span>
                              </TableCell>
                              <TableCell>
                                <FormField
                                  control={form.control}
                                  name={`lines.${index}.quantity`}
                                  render={({ field }) => (
                                    <FormItem className="w-24">
                                      <FormControl>
                                        <Input
                                          className={cn(fillable, "w-full text-right")}
                                          inputMode="decimal"
                                          aria-label={`Quantity of ${line.sku}`}
                                          {...field}
                                          onFocus={(event) => event.currentTarget.select()}
                                          onChange={(event) => field.onChange(plainAmount(event.target.value))}
                                        />
                                      </FormControl>
                                      <p className="text-right text-xs text-muted-foreground">{(product?.stockAvailable ?? 0).toLocaleString()} available</p>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />
                              </TableCell>
                              <TableCell className="pt-5 text-right tabular-nums">{format.money(0)}</TableCell>
                              <TableCell className="pt-5 text-right font-medium tabular-nums">{format.money(0)}</TableCell>
                              <TableCell className="pt-3.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="text-muted-foreground hover:text-destructive"
                                  aria-label={`Remove ${line.sku}`}
                                  onClick={() => lines.remove(index)}
                                >
                                  <XIcon />
                                </Button>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {linesError && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {linesError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className={cn(
                    "mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-primary/50 bg-primary/5 px-5 py-3 font-medium text-primary transition-colors hover:bg-primary/10",
                    next === "Replacement product" && "ring-3 ring-primary/20",
                  )}
                >
                  <PlusIcon className="size-4" />
                  Add a replacement product
                </button>
                <ProductPickerDialog
                  open={pickerOpen}
                  onOpenChange={setPickerOpen}
                  addedIds={lineValues.map((line) => line.productId)}
                  onAdd={addLine}
                  title="Add a replacement product"
                />
              </div>
              <div className="grid items-start gap-6 border-t pt-6 sm:grid-cols-2">
                <div className="space-y-3">
                  <div>
                    <p className="mb-1 font-semibold">Fee</p>
                    <p className="text-xs text-muted-foreground">Only when the customer pays something (e.g. shipping, or a non-GP claim).</p>
                  </div>
                  <FormField
                    control={form.control}
                    name="fee"
                    render={({ field }) => (
                      <FormItem className="max-w-60">
                        <FormLabel>Fee (without VAT)</FormLabel>
                        <FormControl>
                          <Input
                            className={cn(mayChangeFee && fillable, "text-right")}
                            inputMode="decimal"
                            placeholder="Empty: no fee"
                            disabled={!mayChangeFee}
                            {...field}
                            // The form keeps the plain amount; the box shows it with commas.
                            value={withCommas(field.value)}
                            onChange={(event) => field.onChange(plainAmount(event.target.value))}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                        </FormControl>
                        {!mayChangeFee && <FormDescription>The troubleshoot's fee. Only someone allowed to change fees can change it or its VAT.</FormDescription>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="addVat"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox checked={field.value} disabled={!mayChangeFee} onCheckedChange={(checked) => field.onChange(checked === true)} />
                        </FormControl>
                        <FormLabel>Add VAT ({vatRate}%) to the fee</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
                <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 text-right text-sm">
                  <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Fee</dt>
                  <dd className="tabular-nums">{format.money(charge.subtotal)}</dd>
                  <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">VAT ({feeRate}%)</dt>
                  <dd className="tabular-nums">{format.money(charge.tax)}</dd>
                  <dt className="border-t pt-2 font-semibold uppercase">Total</dt>
                  <dd className="border-t pt-2 font-semibold tabular-nums">{format.money(charge.total)}</dd>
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
