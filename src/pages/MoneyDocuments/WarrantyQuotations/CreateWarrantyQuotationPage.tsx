import { zodResolver } from "@hookform/resolvers/zod"
import { BanknoteIcon, CalendarIcon, PackageIcon, PlusIcon, SaveIcon, ShieldAlertIcon, Trash2Icon, UserIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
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
import { Textarea } from "@/components/ui/textarea"
import { newRequestKey } from "@/lib/http"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import { invoiceNumberOf } from "@/pages/MoneyDocuments/Invoices/types"
import { lineAmounts, plainAmount, quantityText } from "@/pages/MoneyDocuments/lineForm"
import { openQuotationOf } from "@/pages/MoneyDocuments/RepairQuotations/types"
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

// Money as the server stores it: 2 decimals at most. The fee is without VAT.
const amount = /^\d{1,12}(\.\d{1,2})?$/

const schema = z
  .object({
    customerId: z.string().min(1, "Choose the customer who gets the replacement"),
    quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
    // "" for none.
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
  .refine((values) => values.validUntil === "" || values.validUntil >= values.quotationDate, {
    path: ["validUntil"],
    message: "On or after the quotation date",
  })

export type WarrantyQuotationValues = z.infer<typeof schema>

interface WarrantyQuotationFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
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

// Shared by the create and edit pages. The totals here are a preview; the server works out the saved ones.
export function WarrantyQuotationForm({ title, submitLabel, back, pending, claim, initial, isEdit = false, onSubmit }: WarrantyQuotationFormProps) {
  const format = useFormat()
  const can = useCan()

  // The fee and its VAT are the troubleshoot's unless the user may change them (the server checks it too).
  const mayChangeFee = can("WARRANTY_QUOTATIONS.CHANGE_FEE")

  const { data: settings } = useSettings()
  const products = useProducts()

  const vatRate = settings?.vatRate ?? 0

  const [pickerOpen, setPickerOpen] = useState(false)
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const form = useForm<WarrantyQuotationValues>({ resolver: zodResolver(schema), defaultValues: initial })
  const lines = useFieldArray({ control: form.control, name: "lines" })
  const lineValues = useWatch({ control: form.control, name: "lines" })
  const fee = useWatch({ control: form.control, name: "fee" })
  const addVat = useWatch({ control: form.control, name: "addVat" })

  // As the warranty invoice's form: the replacement lines are 0.00, the fee is a charge of quantity 1.
  const feeRate = addVat ? vatRate : 0

  const charge = lineAmounts({ price: Number(fee) || 0, quantity: "1", specialPrice: "", discount: "", discountType: "fixed" }, feeRate)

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
        validUntil: values.validUntil || null,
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
          disabled={pending || (isEdit && !form.formState.isDirty)}
        />
      </TopBarActions>
      <form id="warranty-quotation-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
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
          </FormSection>
          <FormSection
            title="Customer"
            description={claim.customer ? "The replacement goes to the customer the unit was sold to." : "Bought elsewhere: pick the customer, or create them first."}
            icon={UserIcon}
            tone="blue"
          >
            {claim.customer ? (
              <div className="space-y-1 text-sm sm:col-span-2">
                <p className="text-muted-foreground">Customer</p>
                <p className="font-medium">
                  {claim.customer.name} <span className="font-normal text-muted-foreground">· {claim.customer.code}</span>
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
                <p className="text-xs text-muted-foreground">What the customer gets, at no charge. The warranty of each new unit is chosen on the invoice.</p>
              </div>
            </div>
            {lines.fields.length === 0 ? (
              <p className="text-sm text-muted-foreground">No replacement product added.</p>
            ) : (
              <ul className="space-y-3">
                {lines.fields.map((line, index) => {
                  const product = productsById.get(line.productId)
                  return (
                    <li key={line.id} className="flex flex-wrap items-start gap-3 rounded-lg border p-4">
                      <ProductThumbnail src={product?.imageUrl ?? null} alt={line.title} />
                      <div className="min-w-48 flex-1">
                        <p className="font-medium">{line.sku}</p>
                        <p className="text-sm">{line.title}</p>
                        <p className="text-xs text-muted-foreground">{product?.stockAvailable ?? 0} available</p>
                      </div>
                      <FormField
                        control={form.control}
                        name={`lines.${index}.quantity`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Quantity</FormLabel>
                            <FormControl>
                              <Input
                                className="w-24"
                                inputMode="decimal"
                                {...field}
                                onFocus={(event) => event.currentTarget.select()}
                                onChange={(event) => field.onChange(plainAmount(event.target.value))}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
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
                    </li>
                  )
                })}
              </ul>
            )}
            {(form.formState.errors.lines?.message ?? form.formState.errors.lines?.root?.message) && (
              <p className="text-sm text-destructive">{form.formState.errors.lines?.message ?? form.formState.errors.lines?.root?.message}</p>
            )}
            <Button type="button" className="w-full" onClick={() => setPickerOpen(true)}>
              <PlusIcon />
              Add a replacement product
            </Button>
            <ProductPickerDialog
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              addedIds={lineValues.map((line) => line.productId)}
              onAdd={addLine}
              title="Add a replacement product"
            />
          </section>
          <FormSection title="Fee" description="Only when the customer pays something (e.g. shipping, or a non-GP claim)." icon={BanknoteIcon} tone="teal">
            <FormField
              control={form.control}
              name="fee"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fee (without VAT)</FormLabel>
                  <FormControl>
                    <Input inputMode="decimal" placeholder="e.g. 2500 (empty: no fee)" disabled={!mayChangeFee} {...field} />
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
                <FormItem className="flex items-center gap-2 sm:mt-7">
                  <FormControl>
                    <Checkbox checked={field.value} disabled={!mayChangeFee} onCheckedChange={(checked) => field.onChange(checked === true)} />
                  </FormControl>
                  <FormLabel>Add VAT ({vatRate}%) to the fee</FormLabel>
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
          </FormSection>
          <FormSection title="Quotation" description="When it is made, until when it holds, and what is printed on it." icon={CalendarIcon} tone="violet">
            <FormField
              control={form.control}
              name="quotationDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Date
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
              name="validUntil"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valid until</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormDescription>Empty: 3 days is printed.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="terms"
              render={({ field }) => (
                <FormItem className="sm:col-span-2 lg:col-span-3">
                  <FormLabel>Terms</FormLabel>
                  <FormControl>
                    <Textarea rows={3} placeholder="Printed on the quotation" {...field} />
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
                    <Input placeholder="e.g. Customer decides on Friday (internal, not printed)" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </FormSection>
        </Card>
      </form>
    </Form>
  )
}
