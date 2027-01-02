import type { ReactNode } from "react"
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { company } from "@/app/company"
import { printedWarranty } from "@/pages/Products/types"
import { paymentTermsLabel, type DocumentCustomer, type Quotation, type QuotationItem } from "./types"

// The printed quotation, an exact copy of the old system's PDF (GP-System-Client/src/components/pdfGenerator.js, document
// "quotation"): the layout, styles and wording are kept as they are there, typos included. Differences, because the data
// differs: the sales person is the quotation's sales manager; the amounts are the server's, to the cent; the VAT label
// uses the saved rate, not a hard-coded 18%. The one wording change the owner chose: the validity line names the last day.
// The pro-forma invoice (the old document "proformaInvoice") is this same document under another name and number.
// The company's details (app/company.ts), as this document lays them out.
const sender = {
  address: company.street,
  city: `${company.city}, ${company.country}`,
  vatRegistration: `VAT Registration No: ${company.vatNumber}`,
  tin: `TIN No: ${company.tin}`,
  tel: company.phones,
  web: `${company.email} / ${company.website}`,
}

// VAT applies to quotations dated from 8 January 2024, as in the old system.
const VAT_FROM = "2024-01-08"

const warrantyTerms = [
  "* Invoice / Warranty card must be produced for warranty claims.",
  `* For warranty claims, contact ${company.legalName} on ${company.warrantyPhones}`,
  "* Good sold are not refundable / returned or exchangeable under any circumstances.",
  "* Wear and tear on wiring, scratches, stains, etc..that do not affect the function of goods, wiring & other accessories on equipment cannot be claimed under warranty.",
  `* Natural perils, misuse of equipment, burnt marks, repairs made by 3rd party other than ${company.legalName}. and any tampering or misuse of equipment renders the warranty void.`,
  `* Installers and End Consumers are advised to insure the Solar System under "General Insurance Policy", as under no circumstances will ${company.legalName} be liable for consequential, special, direct/indirect, incidental, punitive damages, losses or expenses occurred in any such situations.`,
  `* Anyone installing batteries that are not compatible with Solis will take the risk of warranty not being honored by the manufacturer company. Similarly we ${company.name} will also not issue replacements if Manufacturer does not advice us to offer this.`,
]

const paymentTerms = (documentName: string, validUntil: string) => [
  `* This ${documentName} is valid until ${formatDate(validUntil)}.`,
  `* Cheques should be made payable to - ${company.legalName}`,
  `* Forward scanned copy of direct bank deposit slip to : ${company.email}`,
  `* For any querries contact our Accountnatnt on email - ${company.email}`,
  "* Delayed / Overdue payment will be subject to 3% per month on outstanding balances",
  "* Price on items may change according to International Foreign Currency Exchange Rates",
]

const bankLines = company.bankAccounts.map((account) => `* ${company.legalName}. - ${account}`)
const bankAccounts = bankLines.slice(0, -1)
const lastBankAccount = bankLines.at(-1)

// 1234.5 → "1,234.50"
const formatNumber = (value: number) => value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")

// "2026-11-04" → "11/04/2026"
const formatDate = (day: string) => {
  const [year, month, date] = day.split("-")

  return `${month}/${date}/${year}`
}

// The last day a quotation is valid: its Valid until date, else 3 days after its own date.
function lastValidDay({ quotationDate, validUntil }: Pick<Quotation, "quotationDate" | "validUntil">) {
  if (validUntil) return validUntil

  const day = new Date(`${quotationDate}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + 3)

  return day.toISOString().slice(0, 10)
}

// The old address was one line, with the country's name added; the page passes "" for the company's own country (useAddressCountry).
function documentAddress(customer: DocumentCustomer, countryName: string) {
  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")

  return [address, countryName].filter(Boolean).join(", ")
}

// The PDF can only draw PNG and JPEG images; anything else shows "N/A", as a missing image does.
const drawableImage = (url: string | null) => (url && /\.(png|jpe?g)$/i.test(new URL(url).pathname) ? url : null)

interface QuotationDocumentProps {
  quotation: Quotation
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
  // Prints the quotation as a pro-forma invoice with this number.
  proFormaNumber?: string
}

export function QuotationDocument({ quotation, countryName, proFormaNumber }: QuotationDocumentProps) {
  const { items } = quotation

  // The old Subtotal is the lines after their discounts, before VAT.
  const afterDiscounts = quotation.subtotal - quotation.discountTotal

  // Lines can have different rates (a product's own rate), so every rate on the quotation is named.
  const vatRate = [...new Set(items.map((item) => item.taxRate))].join("% / ")

  return (
    <QuotationFrame quotation={quotation} salesPerson={quotation.salesManager.name} countryName={countryName} proFormaNumber={proFormaNumber}>
      <QuotationLines items={items}>
        {items.length > 0 &&
          (quotation.quotationDate >= VAT_FROM ? (
            <View>
              <QuotationSum isFirst label="Subtotal" value={afterDiscounts} />
              <QuotationSum label={`${vatRate}% VAT`} value={quotation.taxTotal} />
              <QuotationSum label="Total" value={quotation.grandTotal} />
            </View>
          ) : (
            <QuotationSum label="Total" value={afterDiscounts} />
          ))}
      </QuotationLines>
    </QuotationFrame>
  )
}

interface QuotationFrameProps {
  quotation: Pick<Quotation, "quotationNumber" | "quotationDate" | "validUntil" | "paymentTerms" | "customer" | "items" | "terms">
  salesPerson: string | undefined
  // Printed when it isn't a sale.
  invoiceType?: "Service" | "Warranty"
  countryName: string
  proFormaNumber?: string
  children: ReactNode
}

// Everything around the tables, the same on a sale's, a repair's and a warranty claim's quotation (../RepairQuotations/
// QuotationPaper.tsx): the letterhead, the customer, the quotation's details and the terms.
export function QuotationFrame({ quotation, salesPerson, invoiceType, countryName, proFormaNumber, children }: QuotationFrameProps) {
  const { customer, items } = quotation

  const isVatApplicable = quotation.quotationDate >= VAT_FROM

  const info: [string, string][] = [
    ["Date", formatDate(quotation.quotationDate)],
    [proFormaNumber ? "Pro-Forma Invoice No." : "Quotation No.", proFormaNumber ?? quotation.quotationNumber],
    ...(invoiceType ? [["Invoice Type", invoiceType] satisfies [string, string]] : []),
    ["Sales Person", salesPerson || "N/A"],
    ["Payment Terms", paymentTermsLabel(quotation.paymentTerms)],
    ["Customer Code", customer.code],
    ["Customer VAT No.", (isVatApplicable && customer.vatNumber) || "-"],
  ]

  // The old cable line: only when the first product is a cable with a warranty.
  const firstProduct = items[0]?.product

  const cableWarranty = firstProduct?.category?.name === "DC & AC Cables" && firstProduct.warrantyMonths > 0 && printedWarranty(firstProduct.warrantyMonths)

  return (
    <QuotationPage
      name={proFormaNumber ? `${proFormaNumber} Pro-Forma Invoice ${customer.name}` : `${quotation.quotationNumber} ${customer.name}`}
      title={proFormaNumber ? "PRO-FORMA INVOICE" : "QUOTATION"}
      info={info}
      customer={customer}
      countryName={countryName}
      isVatApplicable={isVatApplicable}
    >
      {children}
      {/* As in the old PDF, the warranty terms run on to the next page line by line, and the other blocks stay whole.
          All are direct children: inside another View, react-pdf squeezes them onto the end of a full page. The empty
          first one lets a page end right after the table without repeating the space above the terms on the next. */}
      <View style={styles.notes}>
        <View />
        <Text style={styles.h2}>Terms and Conditions: Warranty</Text>
        <Text>* Warranty covers manufacturing defects only.</Text>
        {warrantyTerms.map((line) => (
          <Text key={line} style={styles.notesText}>
            {line}
          </Text>
        ))}
        {cableWarranty && <Text style={styles.notesText}>* Suntree DC & AC cables - {cableWarranty}</Text>}
        <View wrap={false}>
          <Text style={[styles.h2, { marginTop: 10 }]}>Terms and Conditions: Payment</Text>
          {paymentTerms(proFormaNumber ? "Pro-Forma Invoice" : "quotation", lastValidDay(quotation)).map((line) => (
            <Text key={line} style={styles.notesText}>
              {line}
            </Text>
          ))}
        </View>
        <View wrap={false}>
          <Text style={[styles.h2, { marginTop: 10 }]}>Banking Information</Text>
          {bankAccounts.map((line) => (
            <Text key={line} style={styles.notesText}>
              {line}
            </Text>
          ))}
          <Text>{lastBankAccount}</Text>
        </View>
        <View wrap={false}>
          <Text style={[styles.notesText, { marginTop: 10 }]}>
            * Stock will be reserved on a *first-come, first-served basis* upon receipt of the *full payment*.
          </Text>
          <Text style={styles.notesText}>
            * Once the payment is received and confirmed by {company.name}, the stock will be officially reserved for
            your order.
          </Text>
        </View>
        <Text style={styles.footer}>
          This is a system generated{" "}
          <Text style={{ textTransform: "capitalize" }}>{proFormaNumber ? "pro-forma invoice" : "quotation"}</Text>.
          Signature is not required.
        </Text>
      </View>
    </QuotationPage>
  )
}

interface QuotationPageProps {
  // The PDF's own title, shown by the browser.
  name: string
  // The printed heading.
  title: string
  // The box of rows under it.
  info: [string, string][]
  customer: DocumentCustomer
  countryName: string
  isVatApplicable: boolean
  children: ReactNode
}

// The letterhead, the customer and the details: also the top of a credit note (../CreditNotes/CreditNoteDocument.tsx).
export function QuotationPage({ name, title, info, customer, countryName, isVatApplicable, children }: QuotationPageProps) {
  return (
    <Document title={name}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          {/* The old letterhead logo, from public/ (PNG: the PDF can't draw the app's WebP logo). */}
          <Image src="/document-logo.png" />
        </View>
        <View style={styles.infoHeader}>
          <View>
            <View style={styles.sender}>
              <Text>{sender.address}</Text>
              <Text>{sender.city}</Text>
              {isVatApplicable && <Text>{sender.vatRegistration}</Text>}
              {isVatApplicable && <Text>{sender.tin}</Text>}
              <Text>{sender.tel}</Text>
              <Text>{sender.web}</Text>
            </View>
            <View>
              <Text style={{ fontSize: 9, marginTop: 15, marginBottom: 5 }}>Bill To:</Text>
              <View style={styles.customerInfo}>
                <Text>{customer.name}</Text>
                <Text>{documentAddress(customer, countryName)}</Text>
                {customer.email && <Text>{customer.email}</Text>}
                {customer.phones.length > 0 && <Text>Company Tp: {customer.phones.join(" / ")}</Text>}
                {customer.contactPerson && customer.contactPhones.length > 0 && (
                  <Text>{`Contact Person Tp: ${customer.contactPhones.join(" / ")} (${customer.contactPerson})`}</Text>
                )}
              </View>
            </View>
          </View>
          <View style={{ marginTop: -40 }}>
            <Text style={{ marginBottom: 5, fontSize: 15 }}>{title}</Text>
            {info.map(([label, value]) => (
              <View key={label} style={styles.row}>
                <Text style={styles.cell1}>{label}</Text>
                <Text style={styles.cell2}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
        {children}
        <Text style={styles.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  )
}

interface QuotationLinesProps {
  items: QuotationItem[]
  // One more line, for a charge that isn't a product.
  charge?: { label: string; amount: number }
  // The sums under the lines.
  children?: ReactNode
}

// The table of the products quoted.
export function QuotationLines({ items, charge, children }: QuotationLinesProps) {
  const hasDiscounts = items.some((item) => item.discountType !== "none")

  const descCol = hasDiscounts ? styles.qCol2 : styles.qCol2Wide

  const amountCol = hasDiscounts ? styles.qCol8 : styles.qCol8Wide

  return (
    <View style={styles.table}>
      <View style={[styles.tableHeader, styles.quoteTable]}>
        <Text style={[styles.headerCell, styles.qCol1]}>#</Text>
        <Text style={[styles.headerCell, descCol]}>Item Description</Text>
        <Text style={[styles.headerCell, styles.qCol3]}>Image</Text>
        <Text style={[styles.headerCell, styles.qCol4]}>Qty.</Text>
        <Text style={[styles.headerCell, styles.qCol5]}>Unit Price (LKR)</Text>
        {hasDiscounts && <Text style={[styles.headerCell, styles.qCol7]}>Total Discount (LKR)</Text>}
        <Text style={[styles.headerCell, amountCol, { borderRightWidth: 0 }]}>Amount (LKR)</Text>
      </View>
      {items.map((item, index) => {
        const imageSrc = drawableImage(item.product.imageUrl)

        return (
          <View style={[styles.tableRow, styles.quoteTable]} wrap={false} key={item.id}>
            <Text style={[styles.tableCell, styles.qCol1]}>{index + 1}</Text>
            <View style={[styles.tableCell, descCol]}>
              <Text>{item.description}</Text>
              {item.product.description && <Text>{item.product.description}</Text>}
              <Text>{item.product.sku}</Text>
              {item.product.category?.name.includes("Inverter") && item.product.warrantyMonths > 0 && (
                <Text>Warranty Period - {printedWarranty(item.product.warrantyMonths)}</Text>
              )}
            </View>
            <View style={[styles.tableCell, styles.qCol3]}>
              {imageSrc ? <Image src={imageSrc} style={{ marginHorizontal: "auto", width: 32, height: 32 }} /> : <Text>N/A</Text>}
            </View>
            <Text style={[styles.tableCell, styles.qCol4]}>{item.quantity}</Text>
            <Text style={[styles.tableCell, styles.qCol5]}>{formatNumber(item.unitPrice)}</Text>
            {hasDiscounts && (
              <Text style={[styles.tableCell, styles.qCol7]}>{item.discountType === "none" ? "-" : formatNumber(item.discountAmount)}</Text>
            )}
            <Text style={[styles.tableCell, amountCol]}>{formatNumber(item.subtotal - item.discountAmount)}</Text>
          </View>
        )
      })}
      {charge && (
        <View style={[styles.tableRow, styles.quoteTable]} wrap={false}>
          <Text style={[styles.tableCell, styles.qCol1]}>{items.length + 1}</Text>
          <Text style={[styles.tableCell, descCol]}>{charge.label}</Text>
          <Text style={[styles.tableCell, styles.qCol3]}>N/A</Text>
          <Text style={[styles.tableCell, styles.qCol4]}>1</Text>
          <Text style={[styles.tableCell, styles.qCol5]}>{formatNumber(charge.amount)}</Text>
          {hasDiscounts && <Text style={[styles.tableCell, styles.qCol7]}>-</Text>}
          <Text style={[styles.tableCell, amountCol]}>{formatNumber(charge.amount)}</Text>
        </View>
      )}
      {children}
    </View>
  )
}

// The first of several stays on a page that ends inside it, as in the old PDF; the others go to the next page whole.
export function QuotationSum({ label, value, isFirst = false }: { label: string; value: number; isFirst?: boolean }) {
  return (
    <View style={[styles.tableRow, styles.summaryRow, styles.quoteTable]} wrap={isFirst}>
      <Text style={[styles.tableCell, styles.summaryLabel]}>{label}</Text>
      <Text style={[styles.tableCell, styles.summaryValue]}>Rs. {formatNumber(value)}</Text>
    </View>
  )
}

// Same names and values as the old pdfGenerator.js styles (only the ones the quotation uses), without its fontWeight:
// the old react-pdf (v1) ignored it for the built-in Helvetica, so the old PDFs have no bold text, and the current
// version would make the headings bold and wider.
const styles = StyleSheet.create({
  page: {
    backgroundColor: "white",
    marginHorizontal: 30,
    fontSize: 12,
    paddingTop: 40,
    paddingBottom: 10,
  },
  header: {
    width: "25%",
    marginBottom: 20,
  },
  customerInfo: {
    borderWidth: 1,
    borderColor: "black",
    borderRadius: 3,
    padding: 10,
    maxWidth: 300,
  },
  row: {
    flexDirection: "row",
    padding: 2,
    borderWidth: 1,
    borderColor: "black",
    marginTop: -1,
  },
  cell1: {
    paddingRight: 10,
    fontSize: 9,
  },
  cell2: {
    paddingLeft: 40,
    marginLeft: "auto",
  },
  infoHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 10,
    width: "90%",
  },
  sender: {
    fontSize: 10,
  },
  h2: {
    textDecoration: "underline",
    marginBottom: 5,
  },
  notes: {
    marginTop: 15,
    fontSize: 8,
  },
  notesText: {
    maxWidth: "90%",
  },
  pageNumber: {
    position: "absolute",
    right: 60,
    top: 30,
    fontSize: 9,
    color: "grey",
  },
  table: {
    marginTop: 15,
    width: "90%",
  },
  // # + description + image + qty + price + discount + amount = 96%
  qCol1: {
    width: "4%",
  },
  qCol2: {
    width: "23%",
  },
  qCol2Wide: {
    width: "30%",
  },
  qCol3: {
    width: "11%",
    textAlign: "center",
  },
  qCol4: {
    width: "6%",
    textAlign: "center",
  },
  qCol5: {
    width: "15%",
    textAlign: "right",
  },
  qCol7: {
    width: "15%",
    textAlign: "right",
  },
  qCol8: {
    width: "22%",
    textAlign: "right",
  },
  qCol8Wide: {
    width: "30%",
    textAlign: "right",
  },
  quoteTable: {
    justifyContent: "flex-start",
  },
  summaryRow: {
    width: "100%",
  },
  summaryLabel: {
    width: "58%",
    textAlign: "left",
    textTransform: "uppercase",
    fontSize: 9,
    paddingLeft: 2,
  },
  summaryValue: {
    width: "42%",
    textAlign: "right",
    fontSize: 9,
    borderLeftWidth: 0,
    paddingRight: 4,
  },
  tableHeader: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    backgroundColor: "#f2f2f2",
    justifyContent: "space-between",
    borderRightWidth: 1,
    borderRightColor: "black",
    textAlign: "center",
  },
  headerCell: {
    borderRightWidth: 1,
    borderLeftWidth: 1,
    borderColor: "black",
    borderRightColor: "#f2f2f2",
    padding: 6,
    textTransform: "capitalize",
    fontSize: 8,
    overflow: "hidden",
    textAlign: "center",
  },
  tableRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderTopWidth: 1,
    marginTop: -1,
    borderRightWidth: 1,
    borderRightColor: "black",
  },
  tableCell: {
    borderLeftWidth: 1,
    borderColor: "black",
    padding: 3,
    fontSize: 9,
  },
  footer: {
    marginTop: 15,
    left: "27%",
  },
})
