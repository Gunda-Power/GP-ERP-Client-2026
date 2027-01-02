import { zodResolver } from "@hookform/resolvers/zod"
import { ArrowRightIcon, CheckIcon, PackageIcon, PlusIcon, SaveIcon, XIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
import { useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { useMe } from "@/app/auth"
import { company } from "@/app/company"
import { useFormat } from "@/app/settings"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, TopBarButton } from "@/components/TopBarButton"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { WarehouseSelect } from "@/components/WarehouseSelect"
import { newRequestKey } from "@/lib/http"
import { cn } from "@/lib/utils"
import { useWarehouseName } from "@/pages/Admin/api"
import { useInvoice } from "@/pages/MoneyDocuments/Invoices/api"
import type { Invoice } from "@/pages/MoneyDocuments/Invoices/types"
import { checkQuantity, fillable, plainAmount, quantityText, sumQuantities } from "@/pages/MoneyDocuments/lineForm"
import { useProducts } from "@/pages/Products/api"
import { ProductPickerDialog, ProductThumbnail } from "@/pages/Products/ProductPicker"
import type { ProductRow } from "@/pages/Products/types"
import { useCreateStockTransfer } from "./api"
import type { NewStockTransfer, StockTransfer } from "./types"

function linesOfTransfer(transfer: StockTransfer, productsById: Map<string, ProductRow>): Line[] {
  return transfer.items.map((item) => ({
    productId: item.productId,
    sku: item.product.sku,
    title: item.product.title,
    invoiceId: item.invoiceId,
    invoiceNumber: item.invoice?.invoiceNumber ?? null,
    quantity: String(item.quantity),
    soldInFractions: productsById.get(item.productId)?.soldInFractions ?? true,
  }))
}

// One line per product of the invoice (its lines added up), each moving everything the invoice sold of it.
function linesOfInvoice(invoice: Invoice, productsById: Map<string, ProductRow>): Line[] {
  const lines = new Map<string, Line>()

  for (const item of invoice.items) {
    const line = lines.get(item.productId)
    const quantity = sumQuantities([Number(line?.quantity ?? 0), item.quantity])
    lines.set(item.productId, {
      productId: item.productId,
      sku: item.product.sku,
      title: item.product.title,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      quantity: String(quantity),
      soldInFractions: productsById.get(item.productId)?.soldInFractions ?? true,
    })
  }

  return [...lines.values()]
}

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

const warehouseField = z.number().nullable().refine((id): boolean => id !== null, "Choose the warehouse")

const schema = z
  .object({
    fromWarehouseId: warehouseField,
    toWarehouseId: warehouseField,
    remarks: z.string().max(2000, "Up to 2,000 characters"),
    lines: z
      .array(
        z
          .object({
            productId: z.string(),
            sku: z.string(),
            title: z.string(),
            // A line that moves this invoice's committed stock; null moves available stock.
            invoiceId: z.number().nullable(),
            invoiceNumber: z.string().nullable(),
            quantity: quantityText,
            soldInFractions: z.boolean(),
          })
          .superRefine(checkQuantity),
      )
      .min(1, "Add at least one product")
      .max(200, "Up to 200 products"),
  })
  .refine((values) => values.fromWarehouseId === null || values.fromWarehouseId !== values.toWarehouseId, {
    message: "Pick a different warehouse from the one it leaves",
    path: ["toWarehouseId"],
  })

type StockTransferValues = z.infer<typeof schema>
type Line = StockTransferValues["lines"][number]

interface StockTransferFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
  // Edit passes the saved transfer; create from a delivery note passes its invoice; plain create starts empty.
  transfer?: StockTransfer
  invoice?: Invoice
  onSubmit: (transfer: NewStockTransfer) => void
}

// Opened plain from the list, or with ?invoiceId= from a delivery note whose goods are in another warehouse: then the
// lines are that invoice's products, moving its committed stock (warehouses plan, decision 10).
export function CreateStockTransferPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const invoiceId = searchParams.get("invoiceId")

  const [requestKey] = useState(newRequestKey)

  const createTransfer = useCreateStockTransfer(requestKey)

  const save = (transfer: NewStockTransfer) =>
    createTransfer.mutate(transfer, { onSuccess: (created) => navigate(`/stock-transfers/${created.id}`, { replace: true }) })

  if (invoiceId) return <CreateForInvoice invoiceId={invoiceId} pending={createTransfer.isPending} onSubmit={save} />

  return (
    <StockTransferForm
      title="Create stock transfer"
      submitLabel="Create"
      back={{ to: "/stock-transfers", label: "Stock transfers" }}
      pending={createTransfer.isPending}
      onSubmit={save}
    />
  )
}

function CreateForInvoice({ invoiceId, pending, onSubmit }: { invoiceId: string; pending: boolean; onSubmit: (transfer: NewStockTransfer) => void }) {
  const invoice = useInvoice(invoiceId)

  const back = { to: "/stock-transfers", label: "Stock transfers" }

  if (invoice.isPending || invoice.isError) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        {invoice.isPending ? <PageLoader /> : <QueryError error={invoice.error} />}
      </div>
    )
  }

  // The server refuses the others too; say why instead of showing a form that can't be saved.
  const movable = invoice.data.status === "finalized" && invoice.data.deliveryNote?.status === "draft"

  if (!movable) {
    return (
      <div className="space-y-4">
        <TopBarActions>
          <BackButton to={back.to} label={back.label} />
        </TopBarActions>
        <p className="text-sm text-muted-foreground">
          Only a finalized invoice whose delivery note isn&apos;t issued yet has stock that can be moved.
        </p>
      </div>
    )
  }

  return (
    <StockTransferForm
      title={`Move the goods of ${invoice.data.invoiceNumber}`}
      submitLabel="Create"
      back={{ to: `/invoices/${invoice.data.id}`, label: invoice.data.invoiceNumber ?? "Invoice" }}
      pending={pending}
      invoice={invoice.data}
      onSubmit={onSubmit}
    />
  )
}

// Shared by the create and edit pages, laid out as the printed transfer (StockTransferDocument.tsx). The date and
// "created by" aren't asked: they're when and by whom it's made.
export function StockTransferForm({ title, submitLabel, back, pending, transfer, invoice, onSubmit }: StockTransferFormProps) {
  const format = useFormat()
  const { data: me } = useMe()
  const products = useProducts()
  const [pickerOpen, setPickerOpen] = useState(false)
  const productsById = useMemo(() => new Map(products.data?.map((product) => [product.id, product])), [products.data])
  const form = useForm<StockTransferValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      // An invoice's units are all in one warehouse (decision 10): its goods leave from there.
      fromWarehouseId: transfer?.fromWarehouseId ?? invoice?.serialPicks.find((pick) => pick.serialItem.warehouseId !== null)?.serialItem.warehouseId ?? null,
      toWarehouseId: transfer?.toWarehouseId ?? null,
      remarks: transfer?.remarks ?? "",
      lines: transfer ? linesOfTransfer(transfer, productsById) : invoice ? linesOfInvoice(invoice, productsById) : [],
    },
  })
  const lines = useFieldArray({ control: form.control, name: "lines" })
  const lineValues = useWatch({ control: form.control, name: "lines" })
  const fromWarehouseId = useWatch({ control: form.control, name: "fromWarehouseId" })
  const toWarehouseId = useWatch({ control: form.control, name: "toWarehouseId" })
  const fromName = useWarehouseName(fromWarehouseId)

  // What the line can take from the source as stock is now: its free stock (on hand − reserved on transfers). A
  // pending transfer being edited already holds its own lines' stock there, so that counts as free for it. The server
  // checks again when saving, against available stock too.
  const freeInSource = (line: Line) => {
    const level = productsById.get(line.productId)?.stockOnHand.find((each) => each.warehouseId === fromWarehouseId)
    const held =
      transfer?.status === "pending" && transfer.fromWarehouseId === fromWarehouseId
        ? (transfer.items.find((item) => item.productId === line.productId && item.invoiceId === line.invoiceId)?.quantity ?? 0)
        : 0
    return sumQuantities([level?.onHand ?? 0, -(level?.reserved ?? 0), held])
  }

  const linesError = form.formState.errors.lines?.message ?? form.formState.errors.lines?.root?.message

  // The required details, in the order the form asks for them; the first one missing is highlighted.
  const steps = [
    { label: "From", done: fromWarehouseId !== null },
    { label: "To", done: toWarehouseId !== null },
    { label: "Products", done: lineValues.length > 0 },
  ]

  const next = steps.find((step) => !step.done)?.label

  const hasErrors = Object.keys(form.formState.errors).length > 0

  // A pending transfer saves only a change; a rejected one may be resubmitted as it is (e.g. once the stock is there).
  const saveDisabled = pending || (transfer?.status === "pending" && !form.formState.isDirty)

  // A product appears once (and once more per invoice); change its quantity instead of adding it again.
  const addProduct = (product: ProductRow) => {
    if (lineValues.some((line) => line.productId === product.id && line.invoiceId === null)) return
    lines.append({ productId: product.id, sku: product.sku, title: product.title, invoiceId: null, invoiceNumber: null, quantity: "1", soldInFractions: product.soldInFractions })
  }

  const submit = (values: StockTransferValues) =>
    onSubmit({
      // Checked by the schema.
      fromWarehouseId: values.fromWarehouseId!,
      toWarehouseId: values.toWarehouseId!,
      remarks: values.remarks.trim() || null,
      items: values.lines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity), invoiceId: line.invoiceId })),
    })

  return (
    <Form {...form}>
      <TopBarActions>
        <BackButton to={back.to} label={back.label} />
        {/* The top bar is outside the <form>; the `form` attribute ties the button to it. */}
        <TopBarButton
          tone="main"
          type="submit"
          form="stock-transfer-form"
          icon={SaveIcon}
          label={pending ? "Saving…" : submitLabel}
          disabled={saveDisabled}
        />
      </TopBarActions>
      <form id="stock-transfer-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-5">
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
                  <h2 className="mb-3 text-base font-semibold tracking-widest">STOCK TRANSFER</h2>
                  <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
                    <dt className="text-muted-foreground">Transfer No.</dt>
                    <dd className={cn("text-right", !transfer && "text-muted-foreground")}>{transfer?.stockTransferNumber ?? "Given when saved"}</dd>
                    <dt className="text-muted-foreground">Date</dt>
                    <dd className="text-right">{format.date(transfer?.createdAt ?? new Date().toISOString())}</dd>
                    <dt className="text-muted-foreground">Created by</dt>
                    <dd className="text-right">{transfer ? (transfer.creator?.name ?? "—") : me?.name}</dd>
                  </dl>
                </div>
              </div>
              <div className="space-y-2">
                <div className="grid items-start gap-4 sm:grid-cols-[1fr_auto_1fr]">
                  <FormField
                    control={form.control}
                    name="fromWarehouseId"
                    render={({ field }) => (
                      <FormItem className="gap-3 rounded-lg border-[1.5px] border-foreground/70 p-4">
                        <FormLabel className="font-semibold">
                          From
                          <RequiredMark />
                        </FormLabel>
                        <FormControl>
                          <WarehouseSelect
                            ref={field.ref}
                            value={field.value}
                            onChange={field.onChange}
                            className={cn(fillable, "w-full", next === "From" && "ring-3 ring-primary/30")}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <ArrowRightIcon aria-hidden className="hidden size-5 self-center text-muted-foreground sm:block" />
                  <FormField
                    control={form.control}
                    name="toWarehouseId"
                    render={({ field }) => (
                      <FormItem className="gap-3 rounded-lg border-[1.5px] border-foreground/70 p-4">
                        <FormLabel className="font-semibold">
                          To
                          <RequiredMark />
                        </FormLabel>
                        <FormControl>
                          <WarehouseSelect
                            ref={field.ref}
                            value={field.value}
                            onChange={field.onChange}
                            className={cn(fillable, "w-full", next === "To" && "ring-3 ring-primary/30")}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <p className="text-xs text-muted-foreground">Saving reserves the goods in the warehouse they leave, so nobody can sell them on the way.</p>
              </div>
              <div>
                {lines.fields.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className={cn(
                      "flex w-full flex-col items-center gap-2 rounded-xl border-[1.5px] border-dashed border-primary/50 bg-primary/5 px-5 py-10 text-center transition-colors hover:bg-primary/10",
                      next === "Products" && "ring-3 ring-primary/20",
                    )}
                  >
                    <span className="flex items-center gap-2 text-base font-semibold">
                      <PackageIcon className="size-5 text-primary" />
                      Add the products
                      <RequiredMark />
                    </span>
                    <span className="text-muted-foreground">Only free stock can be moved: what is on hand and not already on a transfer.</span>
                    <span className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 font-medium text-primary-foreground">
                      <PlusIcon className="size-4" />
                      Add products
                    </span>
                  </button>
                ) : (
                  <div className="overflow-x-auto">
                    <p className="mb-3 text-xs text-muted-foreground">Only free stock can be moved: what is on hand and not already on a transfer.</p>
                    <Table className="min-w-[40rem]">
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          <TableHead className="w-10 text-center">#</TableHead>
                          <TableHead>Item description</TableHead>
                          <TableHead className="text-center">Image</TableHead>
                          <TableHead className="text-right">{fromName ? `Free in ${fromName}` : "Free"}</TableHead>
                          <TableHead>Qty</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {lines.fields.map((line, index) => {
                          const free = fromWarehouseId === null ? null : freeInSource(line)
                          const short = free !== null && free < (Number(lineValues[index]?.quantity) || 0)
                          return (
                            <TableRow key={line.id} className="align-top [&>td]:py-3">
                              <TableCell className="text-center text-muted-foreground">{index + 1}</TableCell>
                              <TableCell className="max-w-72 whitespace-normal">
                                <p className="font-medium">{line.title}</p>
                                <p className="font-mono text-xs text-muted-foreground">{line.sku}</p>
                                {line.invoiceNumber && <p className="text-xs text-muted-foreground">Sold on {line.invoiceNumber}: stays committed to it</p>}
                              </TableCell>
                              <TableCell>
                                <span className="flex justify-center">
                                  <ProductThumbnail src={productsById.get(line.productId)?.imageUrl ?? null} alt={line.title} />
                                </span>
                              </TableCell>
                              <TableCell className={cn("text-right tabular-nums", short && "font-medium text-destructive")}>
                                {free === null ? "—" : free.toLocaleString()}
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
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />
                              </TableCell>
                              <TableCell>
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
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-primary/50 bg-primary/5 px-5 py-3 font-medium text-primary transition-colors hover:bg-primary/10"
                    >
                      <PlusIcon className="size-4" />
                      Add products
                    </button>
                  </div>
                )}
                {linesError && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {linesError}
                  </p>
                )}
                <ProductPickerDialog
                  open={pickerOpen}
                  onOpenChange={setPickerOpen}
                  addedIds={lineValues.filter((line) => line.invoiceId === null).map((line) => line.productId)}
                  onAdd={addProduct}
                />
              </div>
              <FormField
                control={form.control}
                name="remarks"
                render={({ field }) => (
                  <FormItem className="border-t pt-6">
                    <FormLabel>Remarks</FormLabel>
                    <FormControl>
                      <Input className={fillable} placeholder="e.g. Stock for the repair team" {...field} />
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
            {pending ? "Saving…" : submitLabel === "Create" ? "Create stock transfer" : submitLabel}
          </Button>
        </div>
      </form>
    </Form>
  )
}
