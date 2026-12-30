import { zodResolver } from "@hookform/resolvers/zod"
import { BanknoteIcon, ClipboardCheckIcon, PackageIcon, PlusIcon, SaveIcon, ShieldAlertIcon, Trash2Icon, UserIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useFieldArray, useForm, useWatch, type Control } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { company } from "@/app/company"
import { useCan } from "@/app/auth"
import { useFormat, useSettings } from "@/app/settings"
import { FormSection, RequiredMark } from "@/components/FormSection"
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
import { cn } from "@/lib/utils"
import { newRequestKey } from "@/lib/http"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import { invoiceNumberOf, paymentDetailsLabels, paymentMethodLabels, paymentMethods, type PaymentMethod, type WarrantyChoice } from "@/pages/MoneyDocuments/Invoices/types"
import { useProducts } from "@/pages/Products/api"
import { ProductPickerDialog, ProductThumbnail } from "@/pages/Products/ProductPicker"
import type { ProductRow } from "@/pages/Products/types"
import { lineAmounts, plainAmount, quantityText } from "@/pages/MoneyDocuments/lineForm"
import { openQuotationOf, quotationBlocker } from "@/pages/MoneyDocuments/RepairQuotations/types"
import { useWarrantyQuotation } from "@/pages/MoneyDocuments/WarrantyQuotations/api"
import { useTroubleshoot } from "@/pages/Troubleshoots/api"
import { allows, liveInvoiceOf } from "@/pages/Troubleshoots/types"
import { useCreateWarrantyInvoice } from "./api"
import {
  dayIn,
  durationWords,
  restOfWarranty,
  unavailableBecause,
  warrantyChoiceLabels,
  warrantyChoices,
  warrantyEndPreview,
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

// Shared by the create and edit pages. Saves a draft; its replacement unit is then scanned, and it is finalized (a fee
// confirmed first). The totals here are a preview; the server works out the saved ones.
export function WarrantyInvoiceForm({ title, submitLabel, back, pending, claim, initial, isEdit = false, agreed, onSubmit }: WarrantyInvoiceFormProps) {
  const format = useFormat()
  const can = useCan()

  // The fee and its VAT are the troubleshoot's unless the user may change them (the server checks it too, plan D27).
  const mayChangeFee = can("WARRANTY_INVOICES.CHANGE_FEE") && !agreed

  const { data: settings } = useSettings()
  const products = useProducts()

  const vatRate = settings?.vatRate ?? 0

  const today = dayIn(new Date().toISOString(), settings?.timezone)

  const [pickerOpen, setPickerOpen] = useState(false)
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
  const paymentMethod = useWatch({ control: form.control, name: "paymentMethod" })

  const detailsLabel = paymentMethod ? paymentDetailsLabels[paymentMethod] : undefined

  const fee = useWatch({ control: form.control, name: "fee" })
  const addVat = useWatch({ control: form.control, name: "addVat" })

  // The replacement lines are 0.00; the fee is a charge of quantity 1 with VAT at the settings' rate, or none (the
  // server's serviceTotals, the same way).
  // Made from a quotation: its saved figures.
  const feeRate = agreed?.feeRate ?? (addVat ? vatRate : 0)

  const charge = agreed?.charge ?? lineAmounts({ price: Number(fee) || 0, quantity: "1", specialPrice: "", discount: "", discountType: "fixed" }, feeRate)

  // A GP claim's customer is its own, a quoted one the quotation's: neither is picked here.
  const customer = agreed?.customer ?? claim.customer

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
          disabled={pending || (isEdit && !form.formState.isDirty)}
        />
      </TopBarActions>
      <form id="warranty-invoice-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {agreed && (
          <p className="text-sm text-muted-foreground">
            The customer, the replacement products and the fee are the ones agreed on quotation {agreed.quotationNumber}, so they can&apos;t be changed here.
            {agreed.isConfirmed && " Its confirmation comes with it: nobody confirms the same payment again."}
          </p>
        )}
        <Card className="gap-0 divide-y py-0 shadow-card">
          <FormSection title="Warranty claim" description={`Troubleshoot ${claim.troubleshootNumber}: the faulty unit being replaced.`} icon={ShieldAlertIcon} tone="rose">
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Faulty unit</p>
              <p className="font-medium">{claim.model}</p>
              {claim.serialNumber && <p className="font-mono text-xs text-muted-foreground">{claim.serialNumber}</p>}
            </div>
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Sold on</p>
              <p>{claim.oldInvoiceNumber ? `${claim.oldInvoiceNumber}${claim.soldOn ? `, ${format.date(claim.soldOn)}` : ""}` : `Not sold by ${company.name}`}</p>
            </div>
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Its warranty ends</p>
              <p>{claim.faultyWarrantyEndsAt ? format.date(claim.faultyWarrantyEndsAt) : "Not known"}</p>
            </div>
          </FormSection>
          <FormSection
            title="Customer"
            description={agreed ? "Who gets the replacement, as quoted." : claim.customer ? "The replacement goes to the customer the unit was sold to." : "Bought elsewhere: pick the customer, or create them first."}
            icon={UserIcon}
            tone="blue"
          >
            {customer ? (
              <div className="space-y-1 text-sm sm:col-span-2">
                <p className="text-muted-foreground">Customer</p>
                <p className="font-medium">
                  {customer.name} <span className="font-normal text-muted-foreground">· {customer.code}</span>
                </p>
              </div>
            ) : (
              <>
                <FormField
                  control={form.control}
                  name="customerId"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>
                        Customer
                        <RequiredMark />
                      </FormLabel>
                      <FormControl>
                        <CustomerPicker value={field.value} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {claim.typedCustomer && (
                  <div className="space-y-1 text-sm">
                    <p className="text-muted-foreground">On the troubleshoot</p>
                    <p className="font-medium">{claim.typedCustomer.name}</p>
                    {claim.typedCustomer.phone && <p className="tabular-nums">{claim.typedCustomer.phone}</p>}
                    {claim.typedCustomer.email && <p>{claim.typedCustomer.email}</p>}
                  </div>
                )}
              </>
            )}
          </FormSection>
          <section className="space-y-4 p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-chart-2/15 text-chart-2">
                <PackageIcon className="size-4" />
              </span>
              <div>
                <h2 className="font-medium">Replacement</h2>
                <p className="text-xs text-muted-foreground">
                  What the customer gets, at no charge, and the warranty each new unit gets. Its units are scanned once the draft is saved; stock leaves
                  when the delivery note is issued.
                </p>
              </div>
            </div>
            {lines.fields.length === 0 ? (
              <p className="text-sm text-muted-foreground">No replacement product added.</p>
            ) : (
              <ul className="space-y-3">
                {lines.fields.map((line, index) => {
                  const product = productsById.get(line.productId)
                  return (
                    <li key={line.id} className="space-y-3 rounded-lg border p-4">
                      <div className="flex flex-wrap items-start gap-3">
                        <ProductThumbnail src={product?.imageUrl ?? null} alt={line.title} />
                        <div className="min-w-48 flex-1">
                          <p className="font-medium">{line.sku}</p>
                          <p className="text-sm">{line.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {product?.stockAvailable ?? 0} available
                            {product && product.warrantyMonths > 0 && ` · its warranty: ${durationWords(product.warrantyMonths)}`}
                          </p>
                          {line.scanned > 0 && (
                            <p className="text-xs text-muted-foreground">{line.scanned} unit(s) scanned: a lower quantity takes the last ones off</p>
                          )}
                        </div>
                        <FormField
                          control={form.control}
                          name={`lines.${index}.quantity`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Quantity</FormLabel>
                              <FormControl>
                                <Input className="w-24" inputMode="decimal" disabled={agreed !== undefined} {...field} onFocus={(event) => event.currentTarget.select()} onChange={(event) => field.onChange(plainAmount(event.target.value))} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        {!agreed && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="mt-6 text-destructive"
                            aria-label={`Remove ${line.sku}`}
                            onClick={() => lines.remove(index)}
                          >
                            <Trash2Icon />
                          </Button>
                        )}
                      </div>
                      <WarrantyChoiceField
                        control={form.control}
                        index={index}
                        sku={line.sku}
                        claim={claim}
                        facts={{ today, faultyEndsAt: claim.faultyWarrantyEndsAt, productMonths: product?.warrantyMonths ?? 0 }}
                      />
                    </li>
                  )
                })}
              </ul>
            )}
            {form.formState.errors.lines?.message && <p className="text-sm text-destructive">{form.formState.errors.lines.message}</p>}
            {!agreed && (
              <Button type="button" className="w-full" onClick={() => setPickerOpen(true)}>
                <PlusIcon />
                Add a replacement product
              </Button>
            )}
            <ProductPickerDialog
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              addedIds={lineValues.map((line) => line.productId)}
              onAdd={addLine}
              title="Add a replacement product"
            />
          </section>
          <FormSection title="Fee and payment" description="A fee only when the customer pays something (e.g. shipping, or a non-GP claim)." icon={BanknoteIcon} tone="teal">
            <FormField
              control={form.control}
              name="fee"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fee (without VAT)</FormLabel>
                  <FormControl>
                    <Input inputMode="decimal" placeholder="e.g. 2500 (empty: no fee)" disabled={!mayChangeFee} {...field} />
                  </FormControl>
                  {!mayChangeFee && (
                    <FormDescription>
                      {agreed ? "As agreed on the quotation." : "The troubleshoot's fee. Only someone allowed to change fees can change it or its VAT."}
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="addVat"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 sm:mt-7">
                  <FormControl>
                    <Checkbox checked={field.value} disabled={!mayChangeFee} onCheckedChange={(checked) => field.onChange(checked === true)} />
                  </FormControl>
                  <FormLabel>Add VAT ({agreed?.feeRate || vatRate}%) to the fee</FormLabel>
                </FormItem>
              )}
            />
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Fee</dt>
                <dd className="tabular-nums">{format.money(charge.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">VAT ({feeRate}%)</dt>
                <dd className="tabular-nums">{format.money(charge.tax)}</dd>
              </div>
              <div className="flex justify-between border-t pt-1 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{format.money(charge.total)}</dd>
              </div>
            </dl>
            <FormField
              control={form.control}
              name="paymentMethod"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Payment method
                    {agreed?.isConfirmed && <RequiredMark />}
                  </FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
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
            {detailsLabel && (
              <FormField
                control={form.control}
                name="paymentDetails"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{detailsLabel}</FormLabel>
                    <FormControl>
                      <Input placeholder={paymentMethod === "cheque" ? "e.g. 123456 - ABC Bank" : "e.g. ABC Bank"} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="dueDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Due date
                    <RequiredMark />
                  </FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem className="sm:col-span-2 lg:col-span-3">
                  <FormLabel>Notes</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. Customer collects on Friday (internal, not printed)" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormSection>
          <FormSection title="Taken back" description="What the customer has handed over. The faulty unit is recorded, not put into stock." icon={ClipboardCheckIcon} tone="amber">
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
          </FormSection>
        </Card>
      </form>
    </Form>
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
                    <Input inputMode="numeric" placeholder="e.g. 12" {...field} />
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
                  <Input placeholder={choice === "other" ? "e.g. Agreed with the manufacturer" : "e.g. Damaged by the customer's installation"} {...field} />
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
