import { zodResolver } from "@hookform/resolvers/zod"
import { CheckIcon, PlusIcon, SaveIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { Fragment, useMemo, useState, type ReactNode } from "react"
import { useFieldArray, useForm, useWatch, type Control } from "react-hook-form"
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
import { cn } from "@/lib/utils"
import { newRequestKey } from "@/lib/http"
import { useCustomers } from "@/pages/Customers/api"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import type { CustomerRow } from "@/pages/Customers/types"
import { invoiceNumberOf, paymentDetailsLabels, paymentMethodLabels, paymentMethods, type PaymentMethod, type WarrantyChoice } from "@/pages/MoneyDocuments/Invoices/types"
import { useProducts } from "@/pages/Products/api"
import { ProductPickerDialog, ProductThumbnail } from "@/pages/Products/ProductPicker"
import type { ProductRow } from "@/pages/Products/types"
import { fillable, lineAmounts, plainAmount, quantityText, withCommas } from "@/pages/MoneyDocuments/lineForm"
import { openQuotationOf, quotationBlocker } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { useWarrantyQuotation } from "@/pages/MoneyDocuments/WarrantyQuotations/api"
import { useTroubleshoot } from "@/pages/Troubleshoots/api"
import { allows, liveInvoiceOf } from "@/pages/Troubleshoots/types"
import { useCreateWarrantyInvoice } from "./api"
import {
  collectionMethodLabels,
  dayIn,
  durationWords,
  restOfWarranty,
  unavailableBecause,
  warrantyChoiceLabels,
  warrantyChoices,
  warrantyEndPreview,
  type CollectionMethod,
  type ReplacementLine,
  type WarrantyFacts,
  type WarrantyInvoiceFields,
} from "./types"

// The rules the server checks on save (warranty-invoices.rules.ts, lineWarranty and the stock check), so the form says
// what is wrong before sending: they depend on today, the faulty unit and the products' live stock.
// needsMethod: made from a quotation whose fee is already confirmed.
function formSchema(
  factsOf: (productId: string) => WarrantyFacts,
  availableOf: (productId: string) => number,
  formatDate: (day: string) => string,
  needsMethod: boolean,
) {
  return baseSchema.superRefine((values, ctx) => {
    if (needsMethod && values.paymentMethod === "") ctx.addIssue({ code: "custom", path: ["paymentMethod"], message: "Choose how the fee was paid" })
    if (values.collectionMethod === "") ctx.addIssue({ code: "custom", path: ["collectionMethod"], message: "Choose how the customer gets it" })
    if (values.lines.length === 0) ctx.addIssue({ code: "custom", path: ["lines"], message: "Add the replacement product" })
    if (values.fee !== "" && (!amount.test(values.fee) || Number(values.fee) <= 0)) {
      ctx.addIssue({ code: "custom", path: ["fee"], message: "Enter an amount above 0, e.g. 2500, or leave it empty for no fee" })
    }
    values.lines.forEach((line, index) => {
      const at = (field: keyof LineValues, message: string) => ctx.addIssue({ code: "custom", path: ["lines", index, field], message })
      const quantity = Number(line.quantity)
      if (!line.soldInFractions && !Number.isInteger(quantity)) at("quantity", "Sold in whole units")
      if (quantity <= 0 || quantity > 100) at("quantity", "Up to 100")
      else if (quantity > availableOf(line.productId)) at("quantity", `Only ${availableOf(line.productId)} available`)
      if (line.choice === "") return at("choice", "Choose the warranty the new unit gets")
      const unavailable = unavailableBecause(line.choice, factsOf(line.productId), formatDate)
      if (unavailable) at("choice", `${unavailable}: choose another`)
      if (line.choice === "other" && !/^\d{1,3}$/.test(line.months)) at("months", "Enter the number of months")
      else if (line.choice === "other" && (Number(line.months) < 1 || Number(line.months) > 600)) at("months", "From 1 to 600 months")
      if ((line.choice === "other" || line.choice === "none") && line.reason === "") at("reason", "Say why")
    })
  })
}

const newLine = (product: Pick<ProductRow, "id" | "sku" | "title" | "soldInFractions">): LineValues => ({
  productId: product.id,
  sku: product.sku,
  title: product.title,
  scanned: 0,
  quantity: "1",
  soldInFractions: product.soldInFractions,
  choice: "",
  months: "",
  reason: "",
})

/** The lines as the API takes them: months only for other, a reason only for other and none. */

const replacementLines = (lines: LineValues[]): ReplacementLine[] =>
  lines.map((line) => {
    const choice = line.choice as WarrantyChoice // checked by the schema
    return {
      productId: line.productId,
      quantity: Number(line.quantity),
      warranty: {
        choice,
        ...(choice === "other" && { months: Number(line.months) }),
        reason: choice === "other" || choice === "none" ? line.reason : null,
      },
    }
  })

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

// Money as the server stores it: 2 decimals at most. The fee is without VAT.
const amount = /^\d{1,12}(\.\d{1,2})?$/

const lineSchema = z.object({
  productId: z.string(),
  sku: z.string(),
  title: z.string(),
  // Units already scanned on a saved draft (edit only), to say what a lower quantity does.
  scanned: z.number(),
  quantity: quantityText,
  soldInFractions: z.boolean(),
  // "" until the user picks one: nothing is chosen for them (D24).
  choice: z.enum(["", "rest", "full", "other", "none"]),
  months: z.string(),
  reason: z.string().trim().max(500, "Up to 500 characters"),
})

const baseSchema = z.object({
  customerId: z.string().min(1, "Choose the customer who gets the replacement"),
  paymentMethod: z.enum(["", "cash", "credit", "cheque", "bankTransfer"]),
  paymentDetails: z.string().trim().max(200, "Up to 200 characters"),
  // "" until chosen.
  collectionMethod: z.enum(["", "delivery", "pickup"]),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the due date"),
  notes: z.string().trim().max(2000, "Up to 2,000 characters"),
  // "" for no fee.
  fee: z.string().trim(),
  addVat: z.boolean(),
  lines: z.array(lineSchema),
  faultyUnitReceived: z.boolean(),
  letterReceived: z.boolean(),
})

export type WarrantyInvoiceValues = z.infer<typeof baseSchema>
type LineValues = WarrantyInvoiceValues["lines"][number]

// What the form shows of the claim it issues.
export interface ClaimInfo {
  troubleshootNumber: string
  isNonGp: boolean
  // A GP claim's customer: the replacement goes to them (the server refuses another).
  customer: { id: string; code: string; name: string } | null
  // A non-GP claim's typed customer, to find or create the matching customer.
  typedCustomer: { name: string | null; phone: string | null; email: string | null } | null
  model: string
  serialNumber: string | null
  oldInvoiceNumber: string | null
  // "YYYY-MM-DD", in the company's timezone; null when unknown.
  soldOn: string | null
  faultyWarrantyEndsAt: string | null
}

// The quotation an invoice is made from: what the customer agreed is shown, not typed.
interface AgreedQuotation {
  quotationNumber: string
  customer: { id: string; code: string; name: string }
  // The fee's saved figures and its VAT rate.
  feeRate: number
  charge: { subtotal: number; tax: number; total: number }
  // The payment methods that fit its confirmation; on a saved draft any.
  paymentMethods: PaymentMethod[]
  // It starts with its payment or credit confirmed, so the method is needed.
  isConfirmed: boolean
}

interface WarrantyInvoiceFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  claim: ClaimInfo
  initial: WarrantyInvoiceValues
  // Edit saves only when something changed.
  isEdit?: boolean
  agreed?: AgreedQuotation
  // `changed` says whether the lines and the fee differ from `initial`: the server replaces lines and reprices the fee
  // (at today's VAT rate) only when they are sent, so an edit leaves them out when they didn't change.
  onSubmit: (fields: WarrantyInvoiceFields, changed: { lines: boolean; fee: boolean }) => void
}

// Opened from a troubleshoot confirmed for replacement (?troubleshootId=), by its Create warranty invoice button, or from
// its quotation. While the claim has an open quotation, the invoice is made from it.
export function CreateWarrantyInvoicePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const troubleshootId = searchParams.get("troubleshootId") ?? ""

  const claim = useTroubleshoot(troubleshootId)
  const openQuotation = claim.data && openQuotationOf(claim.data)
  const quotation = useWarrantyQuotation(openQuotation ? String(openQuotation.id) : "")
  const products = useProducts()
  const { data: settings } = useSettings()
  const [requestKey] = useState(newRequestKey)
  const createInvoice = useCreateWarrantyInvoice(requestKey)

  const back = troubleshootId
    ? { to: `/troubleshoots/${troubleshootId}`, label: claim.data?.troubleshootNumber ?? "Troubleshoot" }
    : { to: "/warranty-invoices", label: "Warranty invoices" }

  // Say why before showing a form the server would refuse.
  const live = claim.data && liveInvoiceOf(claim.data)

  const blocked = (() => {
    if (!troubleshootId) {
      return <p className="text-sm text-muted-foreground">A warranty invoice is made from its troubleshoot: open the confirmed claim and use Create warranty invoice.</p>
    }
    if (claim.isPending) return <PageLoader />
    if (claim.isError) return <QueryError error={claim.error} />
    if (live) {
      return (
        <p className="text-sm text-muted-foreground">
          {claim.data.troubleshootNumber} already has warranty invoice{" "}
          <Link to={`/warranty-invoices/${live.id}`} className="font-mono text-primary hover:underline">
            {invoiceNumberOf(live)}
          </Link>
          . A claim has one: cancel it to make another.
        </p>
      )
    }
    if (!allows("createInvoice", claim.data.status)) {
      return <p className="text-sm text-muted-foreground">A warranty invoice is made once the replacement is confirmed, until it is invoiced or cancelled.</p>
    }
    if (openQuotation) {
      const notYet = quotationBlocker(openQuotation)
      if (notYet) {
        return (
          <p className="text-sm text-muted-foreground">
            {claim.data.troubleshootNumber} has quotation{" "}
            <Link to={`/warranty-quotations/${openQuotation.id}`} className="font-mono text-primary hover:underline">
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

  const quoted = openQuotation && quotation.data

  const isCreditConfirmed = quoted?.status === "creditConfirmed"

  const faultyProduct = products.data?.find((product) => product.id === saved.productId && !product.isDeleted)

  return (
    <WarrantyInvoiceForm
      title={quoted ? `Create warranty invoice from quotation ${quoted.quotationNumber}` : `Create warranty invoice for ${saved.troubleshootNumber}`}
      submitLabel="Create"
      back={back}
      pending={createInvoice.isPending}
      claim={{
        troubleshootNumber: saved.troubleshootNumber,
        isNonGp: saved.isNonGp,
        customer: saved.customer,
        typedCustomer: saved.customer ? null : { name: saved.customerName, phone: saved.customerPhone, email: saved.customerEmail },
        model: saved.model,
        serialNumber: saved.serialNumber,
        oldInvoiceNumber: saved.oldInvoiceNumber,
        soldOn: saved.oldInvoiceFinalizedAt && dayIn(saved.oldInvoiceFinalizedAt, settings?.timezone),
        faultyWarrantyEndsAt: saved.faultyWarrantyEndsAt,
      }}
      agreed={
        quoted && {
          quotationNumber: quoted.quotationNumber,
          customer: quoted.customer,
          feeRate: quoted.serviceTaxRate ?? 0,
          charge: { subtotal: quoted.subtotal, tax: quoted.taxTotal, total: quoted.grandTotal },
          paymentMethods: isCreditConfirmed ? ["credit"] : quoted.grandTotal === 0 ? paymentMethods : ["cash", "cheque", "bankTransfer"],
          isConfirmed: quoted.grandTotal !== 0,
        }
      }
      initial={{
        customerId: quoted?.customerId ?? saved.customer?.id ?? "",
        paymentMethod: isCreditConfirmed ? "credit" : "",
        paymentDetails: "",
        collectionMethod: "",
        dueDate: dayIn(new Date().toISOString(), settings?.timezone),
        notes: "",
        fee: (quoted ? quoted.serviceCharge : saved.fee)?.toFixed(2) ?? "",
        addVat: quoted?.serviceTaxRate !== 0,
        // As quoted, or the faulty unit's own product, one unit; each line's warranty is left for the user to choose.
        lines: quoted
          ? quoted.items.map((item) => ({
              ...newLine({ id: item.productId, sku: item.product.sku, title: item.description, soldInFractions: true }), // checked when it was quoted
              quantity: String(item.quantity),
            }))
          : faultyProduct
            ? [newLine(faultyProduct)]
            : [],
        faultyUnitReceived: saved.faultyUnitReceived,
        letterReceived: saved.letterReceived,
      }}
      onSubmit={({ customerId, fee, addVat, ...fields }) =>
        createInvoice.mutate({ ...fields, troubleshootId: saved.id, ...(quoted ? { quotationId: quoted.id } : { customerId, fee, addVat }) }, { onSuccess: (created) => navigate(`/warranty-invoices/${created.id}`, { replace: true }) })
      }
    />
  )
}

// Shared by the create and edit pages, laid out as the invoice itself (WarrantyInvoicePage.tsx). Saves a draft; its
// replacement unit is then scanned, and it is finalized (a fee confirmed first). The totals here are a preview; the server
// works out the saved ones.
export function WarrantyInvoiceForm({ title, submitLabel, back, pending, claim, initial, isEdit = false, agreed, onSubmit }: WarrantyInvoiceFormProps) {
  const format = useFormat()
  const can = useCan()
  const { data: settings } = useSettings()
  const customers = useCustomers()
  const products = useProducts()
  const today = dayIn(new Date().toISOString(), settings?.timezone)
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const schema = useMemo(() => {
    const factsOf = (productId: string): WarrantyFacts => ({
      today,
      faultyEndsAt: claim.faultyWarrantyEndsAt,
      productMonths: productsById.get(productId)?.warrantyMonths ?? 0,
    })
    return formSchema(factsOf, (productId) => productsById.get(productId)?.stockAvailable ?? 0, format.date, agreed?.isConfirmed ?? false)
  }, [today, claim.faultyWarrantyEndsAt, productsById, format.date, agreed?.isConfirmed])
  const form = useForm<WarrantyInvoiceValues>({ resolver: zodResolver(schema), defaultValues: initial })
  const lines = useFieldArray({ control: form.control, name: "lines" })
  const lineValues = useWatch({ control: form.control, name: "lines" })
  const customerId = useWatch({ control: form.control, name: "customerId" })
  const paymentMethod = useWatch({ control: form.control, name: "paymentMethod" })
  const collectionMethod = useWatch({ control: form.control, name: "collectionMethod" })
  const fee = useWatch({ control: form.control, name: "fee" })
  const addVat = useWatch({ control: form.control, name: "addVat" })
  const [pickerOpen, setPickerOpen] = useState(false)

  // The fee and its VAT are the troubleshoot's unless the user may change them (the server checks it too, plan D27).
  const mayChangeFee = can("WARRANTY_INVOICES.CHANGE_FEE") && !agreed

  const vatRate = settings?.vatRate ?? 0

  const detailsLabel = paymentMethod ? paymentDetailsLabels[paymentMethod] : undefined

  // The replacement lines are 0.00; the fee is a charge of quantity 1 with VAT at the settings' rate, or none (the
  // server's serviceTotals, the same way).
  // Made from a quotation: its saved figures.
  const feeRate = agreed?.feeRate ?? (addVat ? vatRate : 0)

  const charge = agreed?.charge ?? lineAmounts({ price: Number(fee) || 0, quantity: "1", specialPrice: "", discount: "", discountType: "fixed" }, feeRate)

  // A GP claim's customer is its own, a quoted one the quotation's: neither is picked here.
  const fixedCustomer = agreed?.customer ?? claim.customer

  const customer = customers.data?.find((item) => item.id === customerId)

  // The required details, in the order the form asks for them; the first one missing is highlighted.
  const steps = [
    { label: "Customer", done: customerId !== "" },
    { label: "Collection method", done: collectionMethod !== "" },
    ...(agreed?.isConfirmed ? [{ label: "Payment method", done: paymentMethod !== "" }] : []),
    { label: "Replacement product", done: lineValues.length > 0 },
    { label: "Its warranty", done: lineValues.length > 0 && lineValues.every((line) => line.choice !== "") },
  ]

  const next = steps.find((step) => !step.done)?.label

  const linesError = form.formState.errors.lines?.message ?? form.formState.errors.lines?.root?.message

  const hasErrors = Object.keys(form.formState.errors).length > 0

  const saveDisabled = pending || (isEdit && !form.formState.isDirty)

  // A product appears once; change its quantity instead of adding it again.
  const addLine = (product: ProductRow) => {
    if (lineValues.some((line) => line.productId === product.id)) return
    lines.append(newLine(product))
  }

  const submit = (values: WarrantyInvoiceValues) =>
    onSubmit(
      {
        customerId: values.customerId,
        paymentMethod: (values.paymentMethod || null) as PaymentMethod | null,
        paymentDetails: (values.paymentMethod && paymentDetailsLabels[values.paymentMethod] && values.paymentDetails) || null,
        collectionMethod: values.collectionMethod as CollectionMethod, // checked by the schema
        dueDate: values.dueDate,
        notes: values.notes || null,
        fee: values.fee === "" ? null : Number(values.fee),
        addVat: values.addVat,
        lines: replacementLines(values.lines),
        faultyUnitReceived: values.faultyUnitReceived,
        letterReceived: values.letterReceived,
      },
      {
        lines: JSON.stringify(replacementLines(values.lines)) !== JSON.stringify(replacementLines(initial.lines)),
        fee: values.fee !== initial.fee || values.addVat !== initial.addVat,
      },
    )

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
        {/* The top bar is outside the <form>; the `form` attribute ties the button to it. */}
        <TopBarButton
          tone="main"
          type="submit"
          form="warranty-invoice-form"
          icon={SaveIcon}
          label={pending ? "Saving…" : submitLabel}
          disabled={saveDisabled}
        />
      </TopBarActions>
      <form id="warranty-invoice-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-5">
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
              The customer, the replacement products and the fee are the ones agreed on quotation {agreed.quotationNumber}, so they can&apos;t be changed here.
              {agreed.isConfirmed && " Its confirmation comes with it: nobody confirms the same payment again."}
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
                  {!fixedCustomer && <p className="text-xs text-muted-foreground">Bought elsewhere: pick the customer, or create them first.</p>}
                  {!fixedCustomer && claim.typedCustomer && (
                    <div className="border-t pt-2 leading-relaxed">
                      <p className="text-xs text-muted-foreground">On the troubleshoot</p>
                      <p className="font-medium">{claim.typedCustomer.name}</p>
                      {claim.typedCustomer.phone && <p className="tabular-nums">{claim.typedCustomer.phone}</p>}
                      {claim.typedCustomer.email && <p>{claim.typedCustomer.email}</p>}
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
                  <SheetRow label="Invoice Type">Warranty Replacement</SheetRow>
                  <SheetRow label="Troubleshoot Ref.">{claim.troubleshootNumber}</SheetRow>
                  <SheetRow label="Collection Method" required>
                    <FormField
                      control={form.control}
                      name="collectionMethod"
                      render={({ field }) => (
                        <FormItem>
                          <Select value={field.value} onValueChange={field.onChange}>
                            <FormControl>
                              <SelectTrigger ref={field.ref} aria-label="Collection Method" className={cn(fillable, "w-full", next === "Collection method" && "ring-3 ring-primary/30")}>
                                <SelectValue placeholder="Choose" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {Object.entries(collectionMethodLabels).map(([value, label]) => (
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
                  </SheetRow>
                  {/* The payment details sit right under the method they belong to. */}
                  <div className="space-y-2">
                    <SheetRow label="Mode of Payment" required={agreed?.isConfirmed}>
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
                                  <SelectValue placeholder={agreed?.isConfirmed ? "Choose how the fee was paid" : "Needed to confirm a fee"} />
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
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[40rem]">
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Faulty unit replaced</TableHead>
                      <TableHead>Serial number</TableHead>
                      <TableHead>Sold on</TableHead>
                      <TableHead>Its warranty ends</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="whitespace-normal">{claim.model}</TableCell>
                      <TableCell className="font-mono">{claim.serialNumber ?? "N/A"}</TableCell>
                      <TableCell>{claim.oldInvoiceNumber ? `${claim.oldInvoiceNumber}${claim.soldOn ? `, ${format.date(claim.soldOn)}` : ""}` : `Not sold by ${company.name}`}</TableCell>
                      <TableCell>{claim.faultyWarrantyEndsAt ? format.date(claim.faultyWarrantyEndsAt) : "Not known"}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              <div className="space-y-3 rounded-md border border-foreground/60 p-3">
                <div>
                  <p className="font-medium">Taken back</p>
                  <p className="text-xs text-muted-foreground">What the customer has handed over. The faulty unit is recorded, not put into stock.</p>
                </div>
                <div className="flex flex-wrap gap-x-10 gap-y-2">
                  <FormField
                    control={form.control}
                    name="faultyUnitReceived"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                        </FormControl>
                        <FormLabel>Faulty unit received</FormLabel>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="letterReceived"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                        </FormControl>
                        <FormLabel>Signed acceptance letter received</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              </div>
              <div>
                <p className="mb-1 font-semibold">
                  Replacement
                  <RequiredMark />
                </p>
                <p className="mb-3 text-xs text-muted-foreground">
                  What the customer gets, at no charge, and the warranty each new unit gets. Its units are scanned once the draft is saved; stock leaves when
                  the delivery note is issued.
                </p>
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
                            <Fragment key={line.id}>
                              <TableRow className="border-b-0 align-top [&>td]:py-3">
                                <TableCell className="pt-5 text-center text-muted-foreground">{index + 1}</TableCell>
                                <TableCell className="max-w-72 whitespace-normal">
                                  <p className="font-medium">{line.title}</p>
                                  <p className="font-mono text-xs text-muted-foreground">{line.sku}</p>
                                  {product && product.warrantyMonths > 0 && (
                                    <p className="text-xs text-muted-foreground">Warranty Period - {durationWords(product.warrantyMonths)}</p>
                                  )}
                                  {line.scanned > 0 && (
                                    <p className="text-xs text-muted-foreground">{line.scanned} unit(s) scanned: a lower quantity takes the last ones off</p>
                                  )}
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
                                            className={cn(!agreed && fillable, "w-full text-right")}
                                            inputMode="decimal"
                                            aria-label={`Quantity of ${line.sku}`}
                                            disabled={agreed !== undefined}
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
                                  {!agreed && (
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
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow className="hover:bg-transparent">
                                <TableCell />
                                <TableCell colSpan={6} className="pt-0 pb-4 whitespace-normal">
                                  <WarrantyChoiceField
                                    control={form.control}
                                    index={index}
                                    sku={line.sku}
                                    claim={claim}
                                    facts={{ today, faultyEndsAt: claim.faultyWarrantyEndsAt, productMonths: product?.warrantyMonths ?? 0 }}
                                  />
                                </TableCell>
                              </TableRow>
                            </Fragment>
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
                {!agreed && (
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
                )}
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
                        {!mayChangeFee && <FormDescription>{agreed ? "As agreed on the quotation." : "The troubleshoot's fee. Only someone allowed to change fees can change it or its VAT."}</FormDescription>}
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
                        <FormLabel>Add VAT ({agreed?.feeRate || vatRate}%) to the fee</FormLabel>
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

// The new unit's warranty (D24): every choice with when it would end, or why it can't be had, so the user reads them
// before picking one. Nothing is picked for them.
function WarrantyChoiceField({
  control,
  index,
  sku,
  claim,
  facts,
}: {
  control: Control<WarrantyInvoiceValues>
  index: number
  sku: string
  claim: ClaimInfo
  facts: WarrantyFacts
}) {
  const format = useFormat()
  const choice = useWatch({ control, name: `lines.${index}.choice` })
  const months = useWatch({ control, name: `lines.${index}.months` })

  const detailOf = (option: WarrantyChoice) => {
    const end = warrantyEndPreview({ choice: option, months: Number(months) || undefined }, facts)
    switch (option) {
      case "rest": {
        if (!end) return null
        if (!claim.soldOn) return `Ends ${format.date(end)}`
        const sum = restOfWarranty(claim.soldOn, end, facts.today)
        return `Sold on ${format.date(claim.soldOn)}${claim.oldInvoiceNumber ? ` on ${claim.oldInvoiceNumber}` : ""}, ${durationWords(sum.total)} warranty: ${durationWords(sum.used)} used, ${durationWords(sum.left)} left. Ends ${format.date(end)}`
      }
      case "full":
        return end && `${durationWords(facts.productMonths)} from the issue: ends ${format.date(end)}`
      case "other":
        return end ? `Ends ${format.date(end)}` : "The months you type, with the reason"
      case "none":
        return "The new unit has no warranty; say why"
    }
  }

  return (
    <div className="space-y-3">
      <FormField
        control={control}
        name={`lines.${index}.choice`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Warranty of the new unit
              <RequiredMark />
            </FormLabel>
            <div role="radiogroup" aria-label={`Warranty of the new ${sku}`} className="grid gap-2 sm:grid-cols-2">
              {warrantyChoices.map((option) => {
                const unavailable = unavailableBecause(option, facts, format.date)
                const selected = field.value === option
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={unavailable !== null && !selected}
                    onClick={() => field.onChange(option)}
                    className={cn(
                      "rounded-lg border p-3 text-left text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      selected ? "border-primary bg-primary/10" : "hover:bg-muted",
                      unavailable !== null && "cursor-not-allowed opacity-60 hover:bg-transparent",
                    )}
                  >
                    <span className="block font-medium">{warrantyChoiceLabels[option]}</span>
                    <span className="block text-xs text-muted-foreground">{unavailable ?? detailOf(option)}</span>
                  </button>
                )
              })}
            </div>
            <FormMessage />
          </FormItem>
        )}
      />
      {(choice === "other" || choice === "none") && (
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          {choice === "other" && (
            <FormField
              control={control}
              name={`lines.${index}.months`}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Months
                    <RequiredMark />
                  </FormLabel>
                  <FormControl>
                    <Input className={fillable} inputMode="numeric" placeholder="e.g. 12" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <FormField
            control={control}
            name={`lines.${index}.reason`}
            render={({ field }) => (
              <FormItem className={cn(choice === "none" && "sm:col-span-2")}>
                <FormLabel>
                  Reason
                  <RequiredMark />
                </FormLabel>
                <FormControl>
                  <Input
                    className={fillable}
                    placeholder={choice === "other" ? "e.g. Agreed with the manufacturer" : "e.g. Damaged by the customer's installation"}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      )}
    </div>
  )
}
