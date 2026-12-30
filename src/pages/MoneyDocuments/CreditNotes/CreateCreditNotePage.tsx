import { zodResolver } from "@hookform/resolvers/zod"
import { SaveIcon } from "lucide-react"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { useFormat } from "@/app/settings"
import { RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton } from "@/components/TopBarButton"
import { WarehouseSelect } from "@/components/WarehouseSelect"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { newRequestKey } from "@/lib/http"
import { cn } from "@/lib/utils"
import { creditForAmount, creditForQuantity, type CreditFigures } from "@/pages/MoneyDocuments/creditAmounts"
import { parseHundredths } from "@/pages/MoneyDocuments/documentAmounts"
import { LineBreakdown } from "@/pages/MoneyDocuments/LineBreakdown"
import { fillable, sumQuantities } from "@/pages/MoneyDocuments/lineForm"
import { fromCents, toCents } from "@/pages/MoneyDocuments/preview"
import { useProducts } from "@/pages/Products/api"
import { ProductThumbnail } from "@/pages/Products/ProductPicker"
import { useCreditableInvoice, useCreateCreditNote } from "./api"
import { leftFigures, typeLabels, type CreditableInvoice, type CreditableLine, type CreditNote, type CreditNoteFields, type CreditNoteType } from "./types"

// The units picked on a line that can still come back: another credit note may have taken some meanwhile.
const pickedUnits = (line: CreditableLine, values: LineValues) =>
  values.serialItemIds.filter((id) => line.units.some((unit) => unit.id === id && unit.problem === null))

// What the server will save, or what it would refuse (mirrors creditLines and assertReturnedUnits in GP-ERP-Server
// src/modules/sales/credit-notes/credit-notes.rules.ts). A line left empty isn't on the credit note.
function workOut(invoice: CreditableInvoice, type: CreditNoteType, values: LineValues[], isSoldInFractions: (productId: string | null) => boolean) {
  const lines = invoice.lines.map((line, index) => (type === "goodsReturn" ? goodsLine(line, values[index], isSoldInFractions(line.productId)) : amountLine(line, values[index])))
  if (type === "goodsReturn") {
    for (const productId of new Set(invoice.lines.map((line) => line.productId))) {
      const indexes = invoice.lines.flatMap((line, index) => (line.productId === productId && line.units.length > 0 ? [index] : []))
      const returned = indexes.reduce((sum, index) => sum + (lines[index].credit?.quantity ?? 0n), 0n)
      const picked = indexes.reduce((sum, index) => sum + (lines[index].credit ? pickedUnits(invoice.lines[index], values[index]).length : 0), 0)
      const missing = indexes.length === 0 ? 0 : sumQuantities([fromCents(returned), -picked, -invoice.lines[indexes[0]].withoutSerial])
      if (missing <= 0) continue
      const last = indexes.findLast((index) => lines[index].credit !== null)
      if (last !== undefined) lines[last].problem ??= `Pick ${missing} more returned serial number(s)`
    }
  }
  const credits = lines.flatMap((line) => line.credit ?? [])
  const sum = (pick: (credit: CreditFigures) => bigint) => credits.reduce((total, credit) => total + pick(credit), 0n)
  const totals = { subtotal: sum((credit) => credit.subtotal), discount: sum((credit) => credit.discount), vat: sum((credit) => credit.vat), total: sum((credit) => credit.total) }
  return { lines, totals, isEmpty: credits.length === 0, overInvoice: totals.total > toCents(invoice.left) }
}

function goodsLine(line: CreditableLine, values: LineValues, soldInFractions: boolean): WorkedLine {
  const hundredths = values.quantity === "" ? 0n : parseHundredths(values.quantity)
  if (hundredths === null) return { credit: null, problem: "Enter a quantity, at most 2 decimals" }
  if (hundredths === 0n) return { credit: null, problem: null }
  const quantity = fromCents(hundredths)
  if (!soldInFractions && !Number.isInteger(quantity)) return { credit: null, problem: "Sold in whole units" }
  if (quantity > line.left.quantity) return { credit: null, problem: `Only ${line.left.quantity} can still be returned` }
  const tooMany = pickedUnits(line, values).length > quantity
  return {
    credit: creditForQuantity(leftFigures(line), hundredths),
    problem: tooMany ? "More serial numbers picked than units returned" : null,
  }
}

function amountLine(line: CreditableLine, values: LineValues): WorkedLine {
  if (values.amount === "") return { credit: null, problem: null }
  const amount = parseHundredths(values.amount)
  if (amount === null) return { credit: null, problem: "Enter an amount, e.g. 1250.50" }
  if (amount === 0n) return { credit: null, problem: null }
  const left = leftFigures(line)
  if (amount > left.total) return { credit: null, problem: "More than is left on this line" }
  return { credit: creditForAmount(left, amount), problem: null }
}

// Everything that can still be credited. Units that can't come back (being repaired, replaced) are left out.
function everythingLeft(invoice: CreditableInvoice): LineValues[] {
  const free = new Set(invoice.lines.flatMap((line) => line.units.filter((unit) => unit.problem === null).map((unit) => unit.id)))
  const withoutSerial = new Map(invoice.lines.map((line) => [line.productId, line.withoutSerial]))
  return invoice.lines.map((line) => {
    const serialItemIds = line.units.filter((unit) => free.has(unit.id)).slice(0, line.left.quantity).map((unit) => unit.id)
    for (const id of serialItemIds) free.delete(id)
    const others = Math.min(sumQuantities([line.left.quantity, -serialItemIds.length]), withoutSerial.get(line.productId) ?? 0)
    withoutSerial.set(line.productId, sumQuantities([withoutSerial.get(line.productId) ?? 0, -others]))
    const quantity = sumQuantities([serialItemIds.length, others])
    return { quantity: quantity > 0 ? String(quantity) : "", amount: line.left.lineTotal > 0 ? line.left.lineTotal.toFixed(2) : "", serialItemIds }
  })
}

// The form's line for each of the invoice's lines, filled from the credit note being edited.
function savedLines(invoice: CreditableInvoice, note: CreditNote | undefined): LineValues[] {
  return invoice.lines.map((line) => {
    const item = note?.items.find((saved) => (line.invoiceItemId === null ? saved.isServiceCharge : saved.invoiceItemId === line.invoiceItemId))
    if (!item) return { quantity: "", amount: "", serialItemIds: [] }
    return note?.type === "goodsReturn"
      ? { quantity: String(item.quantity), amount: "", serialItemIds: item.serialItems.map(({ serialItem }) => serialItem.id) }
      : { quantity: "", amount: item.lineTotal.toFixed(2), serialItemIds: [] }
  })
}

const backCardClass = "absolute inset-x-0 top-0 h-14 overflow-hidden rounded-2xl shadow-md shadow-primary/20"
const backCardFadeClass = "h-full bg-linear-to-r from-transparent via-card/35 to-card/70"
const glassCardClass =
  "relative gap-0 overflow-hidden border-white/60 bg-card/75 py-0 shadow-2xl shadow-primary/15 inset-shadow-sm inset-shadow-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-card/70 dark:shadow-black/40 dark:inset-shadow-white/10"
const glassEdgeClass =
  "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-primary/60 to-transparent"

const schema = z
  .object({
    type: z.enum(["goodsReturn", "amountOnly"]),
    warehouseId: z.number().nullable(),
    reason: z.string().trim().min(1, "Give a reason").max(500),
    // One for each of the invoice's lines, in its order. Checked by workOut.
    lines: z.array(z.object({ quantity: z.string(), amount: z.string(), serialItemIds: z.array(z.number()) })),
  })
  .refine((note) => note.type === "amountOnly" || note.warehouseId !== null, { path: ["warehouseId"], message: "Choose the warehouse the goods came back to" })

type CreditNoteValues = z.infer<typeof schema>
type LineValues = CreditNoteValues["lines"][number]
type WorkedLine = { credit: CreditFigures | null; problem: string | null }

interface CreditNoteFormProps {
  title: string
  submitLabel: string
  pending: boolean
  invoice: CreditableInvoice
  // Edit passes the saved credit note.
  note?: CreditNote
  onSubmit: (fields: CreditNoteFields) => Promise<unknown>
}

export function CreateCreditNotePage() {
  const [searchParams] = useSearchParams()

  const invoiceId = searchParams.get("invoiceId")

  return (
    <div className="space-y-4">
      <TopBarActions>
        <BackButton to={invoiceId ? `/invoices/${invoiceId}` : "/credit-notes"} label={invoiceId ? "Invoice" : "Credit notes"} />
      </TopBarActions>
      {invoiceId ? (
        <CreateFromInvoice invoiceId={invoiceId} />
      ) : (
        <p className="text-sm text-muted-foreground">A credit note is made from an invoice: open it and choose "Create credit note".</p>
      )}
    </div>
  )
}

function CreateFromInvoice({ invoiceId }: { invoiceId: string }) {
  const navigate = useNavigate()
  const invoice = useCreditableInvoice(invoiceId)
  const [requestKey] = useState(newRequestKey)
  const createNote = useCreateCreditNote(requestKey)

  if (!invoice.data) return invoice.isError ? <QueryError error={invoice.error} /> : <PageLoader />

  return (
    <CreditNoteForm
      title={`Create credit note for ${invoice.data.invoiceNumber}`}
      submitLabel="Create credit note"
      pending={createNote.isPending}
      invoice={invoice.data}
      onSubmit={(fields) =>
        createNote.mutateAsync({ invoiceId: Number(invoiceId), ...fields }).then((created) => navigate(`/credit-notes/${created.id}`, { replace: true }))
      }
    />
  )
}

// Shared by the create and edit pages. It lists the invoice's lines with what each has left: fill only the ones to give
// back. The amounts are shares of what the invoice charged (creditAmounts.ts), never typed prices.
export function CreditNoteForm({ title, submitLabel, pending, invoice, note, onSubmit }: CreditNoteFormProps) {
  const format = useFormat()
  const { data: products } = useProducts()
  const form = useForm<CreditNoteValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: note?.type ?? (invoice.goodsReturnProblem ? "amountOnly" : "goodsReturn"),
      warehouseId: note?.warehouseId ?? null,
      reason: note?.reason ?? "",
      lines: savedLines(invoice, note),
    },
  })
  const type = useWatch({ control: form.control, name: "type" })
  const lines = useWatch({ control: form.control, name: "lines" })

  const isReturn = type === "goodsReturn"

  const worked = workOut(invoice, type, lines, (productId) => products?.find((product) => product.id === productId)?.soldInFractions ?? true)

  const nothingLeft = invoice.lines.every((line) => line.left.quantity === 0 && line.left.lineTotal === 0)

  const canSave = !worked.isEmpty && !worked.overInvoice && worked.lines.every((line) => line.problem === null) && !(isReturn && invoice.goodsReturnProblem)

  const totals: [string, bigint][] = [
    ["Subtotal", worked.totals.subtotal],
    ["Discount", -worked.totals.discount],
    ["VAT", worked.totals.vat],
  ]

  const setLine = (index: number, change: Partial<LineValues>) =>
    form.setValue(`lines.${index}`, { ...lines[index], ...change }, { shouldDirty: true })

  // A picked unit is one that came back, so the quantity follows when it would be too small.
  const pickUnit = (index: number, id: number) => {
    const picked = pickedUnits(invoice.lines[index], lines[index])
    const serialItemIds = picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id]
    const quantity = Number(lines[index].quantity) || 0
    setLine(index, { serialItemIds, quantity: serialItemIds.length > quantity ? String(serialItemIds.length) : lines[index].quantity })
  }

  // A refusal is already shown by the mutation's toast.
  const submit = (values: CreditNoteValues) => {
    if (!canSave) return
    const chosen = invoice.lines.flatMap((line, index) => (worked.lines[index].credit ? [{ line, values: values.lines[index] }] : []))
    const common = { reason: values.reason, expectedGrandTotal: fromCents(worked.totals.total) }
    const fields: CreditNoteFields =
      values.type === "goodsReturn" && values.warehouseId !== null
        ? {
            type: "goodsReturn",
            warehouseId: values.warehouseId,
            // The service charge has no goods, so it is never one of a return's lines.
            items: chosen.flatMap(({ line, values: entered }) =>
              line.invoiceItemId === null ? [] : [{ invoiceItemId: line.invoiceItemId, quantity: Number(entered.quantity), serialItemIds: pickedUnits(line, entered) }],
            ),
            ...common,
          }
        : { type: "amountOnly", items: chosen.map(({ line, values: entered }) => ({ invoiceItemId: line.invoiceItemId, amount: Number(entered.amount) })), ...common }
    return onSubmit(fields).catch(() => undefined)
  }

  if (nothingLeft) return <p className="text-sm text-muted-foreground">All of {invoice.invoiceNumber} is already credited.</p>

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-5xl space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="relative pt-3">
          <div aria-hidden className={cn(backCardClass, "bg-primary")}>
            <div className={backCardFadeClass} />
          </div>
          <Card className={glassCardClass}>
            <div className={glassEdgeClass} />
            <div className="flex flex-col gap-6 p-5 text-sm sm:p-8">
              <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                <Info label="Customer" value={`${invoice.customer.code} - ${invoice.customer.name}`} />
                <Info label="Invoice date" value={invoice.finalizedAt ? format.date(invoice.finalizedAt) : "—"} />
                <Info label="Invoice total" value={format.money(invoice.grandTotal)} />
                <Info label="Left to credit" value={format.money(invoice.left)} />
              </dl>
              <div className="grid items-start gap-4 border-t pt-5 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        What to give back
                        <RequiredMark />
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className={cn(fillable, "w-full")}>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="goodsReturn" disabled={invoice.goodsReturnProblem !== null}>
                            {typeLabels.goodsReturn}: the customer brought goods back
                          </SelectItem>
                          <SelectItem value="amountOnly">{typeLabels.amountOnly}: a price correction, no goods</SelectItem>
                        </SelectContent>
                      </Select>
                      {invoice.goodsReturnProblem && <p className="text-xs text-muted-foreground">{invoice.goodsReturnProblem}.</p>}
                    </FormItem>
                  )}
                />
                {isReturn && (
                  <FormField
                    control={form.control}
                    name="warehouseId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          Goods came back to
                          <RequiredMark />
                        </FormLabel>
                        <FormControl>
                          <WarehouseSelect value={field.value} onChange={field.onChange} className={cn(fillable, "w-full")} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="reason"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>
                        Reason
                        <RequiredMark />
                      </FormLabel>
                      <FormControl>
                        <Input className={fillable} maxLength={500} placeholder="Customer ordered one panel too many" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="space-y-2 border-t pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Fill only the lines to give back.</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => form.setValue("lines", everythingLeft(invoice), { shouldDirty: true })}>
                    Credit everything left
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] border-y">
                    <thead className="border-b text-xs text-muted-foreground">
                      <tr className="[&>th]:px-2 [&>th]:py-2.5 [&>th]:font-medium">
                        <th className="text-left">Item</th>
                        <th className="text-right">Invoiced</th>
                        <th className="text-right">Left to credit</th>
                        <th className="w-44 text-left">{isReturn ? "Quantity returned" : "Amount to give back, with VAT"}</th>
                        <th className="text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.lines.map((line, index) => {
                        const { credit, problem } = worked.lines[index]
                        const name = line.product?.sku ?? line.description
                        const isOff = isReturn ? line.left.quantity === 0 : line.left.lineTotal === 0
                        return (
                          <tr key={line.invoiceItemId ?? "service"} className="border-b align-top last:border-b-0 [&>td]:px-2 [&>td]:py-3">
                            <td>
                              <div className="flex items-start gap-3">
                                {line.product && <ProductThumbnail src={line.product.imageUrl} alt={line.description} />}
                                <div className="min-w-0">
                                  <p>{line.description}</p>
                                  {line.product && <p className="text-xs text-muted-foreground">{line.product.sku}</p>}
                                </div>
                              </div>
                              {isReturn && line.units.length > 0 && line.left.quantity > 0 && (
                                <UnitPicker
                                  line={line}
                                  picked={pickedUnits(line, lines[index])}
                                  takenElsewhere={lines.flatMap((other, otherIndex) => (otherIndex === index ? [] : other.serialItemIds))}
                                  onPick={(id) => pickUnit(index, id)}
                                />
                              )}
                              {credit && (
                                <div className="mt-2">
                                  <LineBreakdown
                                    subtotal={fromCents(credit.subtotal)}
                                    discount={fromCents(credit.discount)}
                                    taxable={fromCents(credit.total - credit.vat)}
                                    vatRate={line.taxRate}
                                    vat={fromCents(credit.vat)}
                                    total={fromCents(credit.total)}
                                  />
                                </div>
                              )}
                            </td>
                            <td className="text-right whitespace-nowrap tabular-nums">
                              {line.charged.quantity > 0 && <p>{line.charged.quantity}</p>}
                              <p className="text-xs text-muted-foreground">{format.money(line.charged.lineTotal)}</p>
                            </td>
                            <td className="text-right whitespace-nowrap tabular-nums">
                              {line.charged.quantity > 0 && <p>{line.left.quantity}</p>}
                              <p className="text-xs text-muted-foreground">{format.money(line.left.lineTotal)}</p>
                            </td>
                            <td>
                              {isOff ? (
                                <span className="text-xs text-muted-foreground">
                                  {line.charged[isReturn ? "quantity" : "lineTotal"] === 0 ? (isReturn ? "No goods" : "Free of charge") : "All credited"}
                                </span>
                              ) : (
                                <Input
                                  inputMode="decimal"
                                  aria-label={`${isReturn ? "Quantity returned" : "Amount to give back"}, ${name}`}
                                  aria-invalid={problem !== null}
                                  placeholder={isReturn ? "0" : "0.00"}
                                  className={cn(fillable, "text-right tabular-nums")}
                                  value={isReturn ? lines[index].quantity : lines[index].amount}
                                  onChange={(event) => setLine(index, { [isReturn ? "quantity" : "amount"]: event.target.value.trim() })}
                                />
                              )}
                              {problem && <p className="mt-1 text-xs text-destructive">{problem}</p>}
                            </td>
                            <td className="text-right font-medium whitespace-nowrap tabular-nums">{credit ? format.money(fromCents(credit.total)) : "—"}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-2">
                {totals.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-right text-muted-foreground">{label}</dt>
                    <dd className="text-right tabular-nums">{format.money(fromCents(value) || 0)}</dd>
                  </div>
                ))}
                <dt className="border-t pt-2 text-right font-semibold">Total to credit</dt>
                <dd className="border-t pt-2 text-right font-semibold tabular-nums">{format.money(fromCents(worked.totals.total))}</dd>
              </dl>
              {worked.overInvoice && (
                <p className="text-right text-sm text-destructive">The invoice has only {format.money(invoice.left)} left to credit.</p>
              )}
            </div>
          </Card>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="strong" className="h-10 px-4" disabled={pending || !canSave || (note !== undefined && !form.formState.isDirty)}>
            <SaveIcon />
            {pending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </Form>
  )
}

// The units the customer has of a line's product: tick the ones that came back, or scan one into the search box.
function UnitPicker({ line, picked, takenElsewhere, onPick }: { line: CreditableLine; picked: number[]; takenElsewhere: number[]; onPick: (id: number) => void }) {
  const [search, setSearch] = useState("")

  const text = search.trim().toLowerCase()

  const shown = line.units.filter((unit) => unit.serialNumber.toLowerCase().includes(text))

  // A scanner ends with Enter: it picks the unit instead of sending the form.
  const pickScanned = () => {
    const unit = line.units.find((one) => one.serialNumber.toLowerCase() === text)
    if (!unit || unit.problem || takenElsewhere.includes(unit.id)) return
    if (!picked.includes(unit.id)) onPick(unit.id)
    setSearch("")
  }

  return (
    <div className="mt-2 space-y-2 rounded-md border p-2">
      <p className="text-xs text-muted-foreground">
        Returned serial numbers: {picked.length} picked
        {line.withoutSerial > 0 && `, ${line.withoutSerial} unit(s) were sold without one`}
      </p>
      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return
          event.preventDefault()
          pickScanned()
        }}
        placeholder="Scan or search a serial number"
        aria-label={`Serial number, ${line.product?.sku ?? line.description}`}
        className={cn(fillable, "h-8 text-xs")}
      />
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {shown.map((unit) => (
          <li key={unit.id}>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={picked.includes(unit.id)}
                disabled={unit.problem !== null || takenElsewhere.includes(unit.id)}
                onCheckedChange={() => onPick(unit.id)}
              />
              <span className="font-mono">{unit.serialNumber}</span>
              {unit.problem && <span className="text-muted-foreground">{unit.problem}</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="text-xs text-muted-foreground">No unit of this invoice matches.</li>}
      </ul>
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words font-medium">{value}</dd>
    </div>
  )
}
