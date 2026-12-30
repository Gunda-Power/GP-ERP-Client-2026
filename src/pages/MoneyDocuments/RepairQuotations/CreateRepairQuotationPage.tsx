import { zodResolver } from "@hookform/resolvers/zod"
import { CalendarIcon, ClipboardListIcon, PackageIcon, SaveIcon, UserIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"
import { useCan } from "@/app/auth"
import { useFormat, useSettings } from "@/app/settings"
import { FormSection, RequiredMark } from "@/components/FormSection"
import { PageLoader } from "@/components/PageLoader"
import { QueryError } from "@/components/StatusView"
import { TopBarActions } from "@/components/TopBarActions"
import { BackButton, TopBarButton } from "@/components/TopBarButton"
import { Card } from "@/components/ui/card"
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { newRequestKey } from "@/lib/http"
import { CustomerPicker } from "@/pages/Customers/CustomerPicker"
import { invoiceNumberOf, isCancelled } from "@/pages/MoneyDocuments/Invoices/types"
import { lineAmounts } from "@/pages/MoneyDocuments/lineForm"
import type { JobInfo } from "@/pages/MoneyDocuments/RepairInvoices/CreateRepairInvoicePage"
import { useProducts } from "@/pages/Products/api"
import { useRepair } from "@/pages/Repairs/api"
import { canQuote } from "@/pages/Repairs/types"
import { useCreateRepairQuotation } from "./api"
import { openQuotationOf, type RepairQuotationFields } from "./types"

// Money as the server stores it: 2 decimals at most. Prices and the service charge are without VAT.
const amount = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount, e.g. 1250.50")

const schema = z
  .object({
    customerId: z.string().min(1, "Choose the customer who pays"),
    quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
    // "" for none.
    validUntil: z.string(),
    notes: z.string().trim().max(2000, "Up to 2,000 characters"),
    terms: z.string().trim().max(5000, "Up to 5,000 characters"),
    serviceCharge: amount,
    // The repair's spare parts, one line each; only the price can change.
    lines: z.array(z.object({ productId: z.string(), sku: z.string(), title: z.string(), quantity: z.number(), unitPrice: amount })),
  })
  .refine((values) => values.validUntil === "" || values.validUntil >= values.quotationDate, {
    path: ["validUntil"],
    message: "On or after the quotation date",
  })

export type RepairQuotationValues = z.infer<typeof schema>

interface RepairQuotationFormProps {
  title: string
  submitLabel: string
  back: { to: string; label: string }
  pending: boolean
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

// Shared by the create and edit pages. The totals here are a preview; the server works out the saved ones.
export function RepairQuotationForm({
  title,
  submitLabel,
  back,
  pending,
  job,
  chargeIsOpen,
  initial,
  isEdit = false,
  partsChanged = false,
  onSubmit,
}: RepairQuotationFormProps) {
  const format = useFormat()
  const can = useCan()

  // Without it the prices are the server's to keep (the product's, the repair's charge), so they aren't sent: a stale
  // product price in this browser can't then be refused as a change.
  const mayChangePrices = can("REPAIR_QUOTATIONS.CHANGE_PRICES")

  const mayChangeCharge = mayChangePrices || chargeIsOpen

  const { data: settings } = useSettings()

  const vatRate = settings?.vatRate ?? 0

  const form = useForm<RepairQuotationValues>({ resolver: zodResolver(schema), defaultValues: initial })

  const lines = useWatch({ control: form.control, name: "lines" })

  const serviceCharge = useWatch({ control: form.control, name: "serviceCharge" })

  // As the repair invoice's form: a part is a line with no discount; the service charge is one more, of quantity 1.
  const amounts = useMemo(() => {
    const line = (price: string, quantity: number) =>
      lineAmounts({ price: Number(price) || 0, quantity: String(quantity), specialPrice: "", discount: "", discountType: "fixed" }, vatRate)
    return { parts: lines.map((each) => line(each.unitPrice, each.quantity)), service: line(serviceCharge, 1) }
  }, [lines, serviceCharge, vatRate])

  const all = [...amounts.parts, amounts.service]

  const sum = (pick: (line: ReturnType<typeof lineAmounts>) => number) => all.reduce((total, line) => total + pick(line), 0)

  const submit = (values: RepairQuotationValues) =>
    onSubmit(
      {
        customerId: values.customerId,
        quotationDate: values.quotationDate,
        validUntil: values.validUntil || null,
        notes: values.notes || null,
        terms: values.terms || null,
        ...(mayChangeCharge && { serviceCharge: Number(values.serviceCharge) }),
        prices: mayChangePrices ? values.lines.map((line) => ({ productId: line.productId, unitPrice: Number(line.unitPrice) })) : [],
      },
      partsChanged ||
        values.serviceCharge !== initial.serviceCharge ||
        values.lines.some((line, index) => line.unitPrice !== initial.lines[index]?.unitPrice),
    )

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
          disabled={pending || (isEdit && !partsChanged && !form.formState.isDirty)}
        />
      </TopBarActions>
      <form id="repair-quotation-form" onSubmit={form.handleSubmit(submit)} className="mx-auto max-w-6xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {partsChanged && (
          <p className="rounded-md border border-chart-3/40 bg-chart-3/10 px-3 py-2 text-sm">
            The repair&apos;s spare parts changed. The lines below are the parts as they are now: check their prices and save.
          </p>
        )}
        <Card className="gap-0 divide-y py-0 shadow-card">
          <FormSection
            title="Repair"
            description={`Repair ${job.repairNumber}, from repair received note ${job.repairReceivedNoteNumber}.`}
            icon={ClipboardListIcon}
            tone="violet"
          >
            <div className="space-y-1 text-sm sm:col-span-2 lg:col-span-3">
              <p className="text-muted-foreground">Items to repair</p>
              <ul className="space-y-0.5">
                {job.items.map((item, index) => (
                  <li key={index}>
                    {item.model}
                    {item.serialNumber && <span className="ml-2 font-mono text-xs text-muted-foreground">{item.serialNumber}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </FormSection>
          <FormSection
            title="Customer"
            description={job.isNonGp ? "Bought elsewhere: pick the customer who pays, or create them first." : "Who pays: the item's owner by default."}
            icon={UserIcon}
            tone="blue"
          >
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
            {job.typedCustomer && (
              <div className="space-y-1 text-sm">
                <p className="text-muted-foreground">On the repair received note</p>
                <p className="font-medium">{job.typedCustomer.name}</p>
                {job.typedCustomer.phone && <p className="tabular-nums">{job.typedCustomer.phone}</p>}
              </div>
            )}
          </FormSection>
          <FormSection title="Quotation" description="When it is made, until when it holds, and what is printed on it." icon={CalendarIcon} tone="teal">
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
          <section className="space-y-4 p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-chart-3/18 text-chart-3">
                <PackageIcon className="size-4" />
              </span>
              <div>
                <h2 className="font-medium">Charges</h2>
                <p className="text-xs text-muted-foreground">
                  The repair&apos;s spare parts and its service charge, without VAT. Parts are added and removed on the repair.{" "}
                  {mayChangePrices
                    ? "Enter 0 for what the customer doesn't pay (e.g. under warranty)."
                    : mayChangeCharge
                      ? "The repair has no service charge yet: enter the one to quote."
                      : "Each part at its product's price and the repair's charge: only someone allowed to change prices can change them."}
                </p>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead>Unit price</TableHead>
                  <TableHead className="text-right">VAT ({vatRate}%)</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {initial.lines.map((line, index) => (
                  <TableRow key={line.productId}>
                    <TableCell className="max-w-72 align-top whitespace-normal">
                      <span className="block font-medium">{line.sku}</span>
                      <span className="block text-sm">{line.title}</span>
                    </TableCell>
                    <TableCell className="text-right align-top tabular-nums">{line.quantity}</TableCell>
                    <TableCell className="align-top">
                      <FormField
                        control={form.control}
                        name={`lines.${index}.unitPrice`}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <Input className="w-36" inputMode="decimal" aria-label={`Unit price of ${line.sku}`} disabled={!mayChangePrices} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </TableCell>
                    <TableCell className="text-right align-top tabular-nums">{format.money(amounts.parts[index]?.tax ?? 0)}</TableCell>
                    <TableCell className="text-right align-top tabular-nums">{format.money(amounts.parts[index]?.total ?? 0)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell className="align-top font-medium">
                    Service charge
                    <RequiredMark />
                  </TableCell>
                  <TableCell />
                  <TableCell className="align-top">
                    <FormField
                      control={form.control}
                      name="serviceCharge"
                      render={({ field }) => (
                        <FormItem>
                          <FormControl>
                            <Input className="w-36" inputMode="decimal" aria-label="Service charge" disabled={!mayChangeCharge} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{format.money(amounts.service.tax)}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{format.money(amounts.service.total)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">{format.money(sum((line) => line.subtotal))}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">VAT ({vatRate}%)</dt>
                <dd className="tabular-nums">{format.money(sum((line) => line.tax))}</dd>
              </div>
              <div className="flex justify-between border-t pt-1 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{format.money(sum((line) => line.total))}</dd>
              </div>
            </dl>
          </section>
        </Card>
      </form>
    </Form>
  )
}
