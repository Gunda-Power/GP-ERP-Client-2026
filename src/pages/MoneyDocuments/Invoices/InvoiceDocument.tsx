import type { ReactNode } from "react"
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { company } from "@/app/company"
import { amountInWords, ssclNote, supplier } from "@/pages/MoneyDocuments/RepairInvoices/types"
import { printedWarranty } from "@/pages/Products/types"
import { accessoryText, serialsFitOneRow, invoiceNumberOf, paymentMethodLabels, type Invoice, type InvoiceCustomer, type InvoiceItem, type InvoiceSerialPick } from "./types"

// The printed tax invoice, an exact copy of the old system's (GP-System-Client/src/components/invoices/
// invoicePDFGenerator.js, createTaxInvoicePDF): the layout, styles and wording are kept as they are there. The old
// react-pdf (v1) took `border: true` etc. as a 1pt border and `false` as none; here they're written as widths. Unlike the
// quotation, the old invoice used Times New Roman with a bold face, so fontWeight is kept. Differences, because the data
// differs: the amounts are the server's, to the cent; the VAT label uses the saved rate, not a hard-coded 18%; VAT always
// applies (every invoice here is after the old VAT start date, 2024-01-08). Service and warranty invoices here are the
// old system's own, imported; the new ones are ../RepairInvoices and ../WarrantyInvoices.
Font.register({
  family: "TimesNewRoman",
  fonts: [{ src: "/fonts/times-new-roman.ttf" }, { src: "/fonts/times-new-roman-bold.ttf", fontWeight: "bold" }],
})

const paymentTerms = [
  `* Cheques should be made payable to - ${company.legalName}`,
  `* Forward scanned copy of direct bank deposit slip to : ${company.email}`,
  `* For any queries, contact our Accountant via email: ${company.email}`,
  "* Delayed / Overdue payment will be subject to 3% per month on outstanding balances",
  "* Price of items may change according to International Foreign Currency Exchange Rates",
]

// The width of the serials' cell: 70% of the table, which is 90% of the page less its margins, less the row's padding.
const serialRowWidth = 333

const bankLines = company.bankAccounts.map((account) => `* ${company.legalName}. - ${account}`)
const bankAccounts = bankLines.slice(0, -1)
const lastBankAccount = bankLines.at(-1)

// 1234.5 → "1,234.50"
const formatNumber = (value: number) => value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")

// "2026-11-04" → "11/04/2026"
const formatDay = (day: string) => {
  const [year, month, date] = day.split("-")

  return `${month}/${date}/${year}`
}

// The old address was one line, with the country's name added; the page passes "" for the company's own country (useAddressCountry).
function documentAddress(customer: InvoiceCustomer, countryName: string) {
  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")

  return [address, countryName].filter(Boolean).join(", ")
}

interface InvoiceDocumentProps {
  invoice: Invoice
  // "11/06/2026": the day it was finalized (a draft: made), in the company timezone.
  invoiceDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function InvoiceDocument({ invoice, invoiceDate, countryName }: InvoiceDocumentProps) {
  const { items } = invoice

  const isService = invoice.type === "service"

  // Lines can have different rates (a product's own rate), so every rate on the invoice is named.
  const vatRate = isService ? String(invoice.serviceTaxRate ?? 0) : [...new Set(items.map((item) => item.taxRate))].join("% / ")

  const references =
    invoice.type === "sales"
      ? []
      : [
          `* Invoice Type: ${isService ? "Service" : "Warranty"}`,
          invoice.troubleshootId && `* Troubleshooting Ref.: ${invoice.troubleshootId}`,
          invoice.oldSerialNumber && `* Old S/N: ${invoice.oldSerialNumber}`,
          invoice.oldInvoiceNumber && `* Old Invoice No.: ${invoice.oldInvoiceNumber}`,
        ]

  return (
    <InvoiceFrame
      invoice={invoice}
      invoiceDate={invoiceDate}
      references={references}
      countryName={countryName}
      // Imported warranty invoices didn't bring their collection method.
      collectionMethod={invoice.type === "warranty" ? "" : undefined}
      serialPicks={invoice.serialPicks}
    >
      {isService ? (
        <>
          <ReceivedItemsHeader />
          <View style={{ marginTop: 10 }}>
            <ServiceSum label="Service Charge" value={invoice.serviceCharge ?? 0} />
            <ServiceSum label={`${vatRate}% VAT`} value={invoice.taxTotal} />
            <ServiceSum label="TOTAL" value={invoice.grandTotal} isBold />
          </View>
        </>
      ) : (
        <>
          <InvoiceLines items={items} isWarranty={invoice.type === "warranty"} />
          {items.length > 0 && <InvoiceSums invoice={invoice} vatRate={vatRate} />}
        </>
      )}
    </InvoiceFrame>
  )
}

interface InvoiceFrameProps {
  invoice: Pick<Invoice, "draftNumber" | "invoiceNumber" | "status" | "dueDate" | "grandTotal" | "paymentMethod" | "paymentDetails"> & {
    customer: InvoiceCustomer
    quotation: { quotationNumber: string } | null
    items: InvoiceItem[]
  }
  invoiceDate: string
  // What it is about, under Additional Information.
  references?: (string | null | false)[]
  countryName: string
  // A warranty invoice's, printed in place of the payment.
  collectionMethod?: string
  // The units to list at the end.
  serialPicks: InvoiceSerialPick[]
  // The rows of its table.
  children: ReactNode
}

// Everything around the table, the same on a sale's, a repair's (../RepairInvoices) and a warranty claim's invoice
// (../WarrantyInvoices).
//
// Pages must end where the old PDF ended them. The current react-pdf moves a whole block to the next page when only its
// bottom margin doesn't fit, so the space under a block is a Space. The old one kept the banking block whole only when the
// page had room for it below the top of the terms, and else split it line by line: minPresenceAhead moves it whole, and
// only works with something before it on the page, which is the mark (bankingMark).
export function InvoiceFrame({ invoice, invoiceDate, references = [], countryName, collectionMethod, serialPicks, children }: InvoiceFrameProps) {
  const { customer } = invoice

  const number = invoiceNumberOf(invoice)

  const purchaserTin = customer.tinNumber || customer.vatNumber?.split("-")[0] || "N/A"

  const modeOfPayment = invoice.paymentMethod
    ? `${paymentMethodLabels[invoice.paymentMethod]}${invoice.paymentDetails ? ` (${invoice.paymentDetails})` : ""}`
    : ""

  return (
    <Document title={`${number} ${customer.name}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          <View style={styles.logoSection}>
            {/* The old system's grey letterhead logo, from public/. */}
            <Image src="/invoice-logo.png" />
          </View>
        </View>
        <View style={styles.taxInvoiceHeaderContainer}>
          <Text style={styles.taxInvoiceTitle}>{invoice.status === "draft" || invoice.status === "prepared" ? "DRAFT INVOICE" : "TAX INVOICE"}</Text>
        </View>
        <View style={styles.topRow}>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Date of Invoice: <Text style={styles.value}>{invoiceDate}</Text>
            </Text>
          </View>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Tax Invoice No.: <Text style={styles.value}>{number}</Text>
            </Text>
          </View>
        </View>
        <View style={styles.supplierPurchaserRow}>
          <View style={styles.box}>
            <Text style={styles.boxLabel}>
              Supplier’s TIN: <Text style={styles.boxValue}>{supplier.tin}</Text>
            </Text>
            <Text style={styles.boxValue}>{supplier.name}</Text>
            <Text style={styles.boxValue}>{supplier.address}</Text>
            <Text style={styles.boxValue}>{supplier.tel}</Text>
            <Text style={styles.boxValue}>{supplier.email}</Text>
          </View>
          <View style={styles.box}>
            <Text style={styles.boxLabel}>
              Purchaser’s TIN: <Text style={styles.boxValue}>{purchaserTin}</Text>
            </Text>
            <Text style={styles.boxLabel}>
              Purchaser’s VAT: <Text style={styles.boxValue}>{customer.vatNumber || "N/A"}</Text>
            </Text>
            <Text style={styles.boxValue}>{customer.name}</Text>
            <Text style={styles.boxValue}>{documentAddress(customer, countryName)}</Text>
            <Text style={styles.boxValue}>{customer.phones.join(" / ")}</Text>
            <Text style={styles.boxValue}>{customer.email ?? ""}</Text>
          </View>
        </View>
        <View style={styles.deliverySupplyRow}>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Date of Delivery: <Text style={styles.value}>{formatDay(invoice.dueDate)}</Text>
            </Text>
          </View>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Place of Supply: <Text style={styles.value}>{supplier.placeOfSupply}</Text>
            </Text>
          </View>
        </View>
        <View style={styles.additionalInfo}>
          <Text>Additional Information: </Text>
          <Text style={styles.value}>* Customer Code: {customer.code}</Text>
          {invoice.quotation && <Text style={styles.value}>* Quotation Ref.: {invoice.quotation.quotationNumber}</Text>}
          {references.filter(Boolean).map((reference) => (
            <Text key={String(reference)} style={styles.value}>
              {reference}
            </Text>
          ))}
          <Text style={styles.value}>{ssclNote}</Text>
        </View>
        <View style={styles.table}>{children}</View>
        <Space height={12} />
        {/* Inside a View, so its minHeight on a page that ends in it shrinks nothing above. */}
        <View>
          <View style={styles.bottomFields}>
            <Text>
              Total Amount in words: <Text style={{ fontWeight: "bold" }}>{amountInWords(invoice.grandTotal)}</Text>
            </Text>
            <Space height={3} />
            <Text>
              {collectionMethod === undefined ? "Mode of Payment: " : "Collection Method: "}
              <Text style={{ fontWeight: "bold" }}>{collectionMethod ?? modeOfPayment}</Text>
            </Text>
            <Space height={3} />
          </View>
        </View>
        <Space height={10} />
        <View style={styles.notes}>
          {/* Lets a page end right above the terms. */}
          <View />
          <Text style={styles.h2}>Terms and Conditions: Payment</Text>
          <Space height={5} />
          {paymentTerms.map((line) => (
            <Text key={line} style={styles.notesText}>
              {line}
            </Text>
          ))}
          <View>
            <View style={styles.bankingMark} />
            <Text style={[styles.h2, { marginTop: 10 }]} minPresenceAhead={1000}>
              Banking Information
            </Text>
            <Space height={5} />
            {bankAccounts.map((line) => (
              <Text key={line} style={styles.notesText}>
                {line}
              </Text>
            ))}
            <Text>{lastBankAccount}</Text>
            <Text style={styles.footer}>This is a system generated invoice. Signature is not required.</Text>
            <Space height={15} />
          </View>
        </View>
        <InvoiceSerials number={number} items={invoice.items} picks={serialPicks} />
        <Text style={styles.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  )
}

// The header and a row for each product.
export function InvoiceLines({ items, isWarranty = false, charge }: { items: InvoiceItem[]; isWarranty?: boolean; charge?: { label: string; amount: number } }) {
  const hasDiscount = items.some((item) => item.discountType !== "none")

  const descCol = [styles.col2, hasDiscount ? {} : { width: "35%" }]

  const priceCol = [styles.col4, hasDiscount ? {} : { width: "20%" }]

  const amountCol = [styles.col7, hasDiscount ? {} : { width: "25%" }]

  return (
    <>
      <View style={styles.tableHeader}>
        <View style={[styles.headerCell, styles.col1]}>
          <Text style={{ textAlign: "center" }}>Reference</Text>
        </View>
        <View style={[styles.headerCell, ...descCol]}>
          <Text style={{ textAlign: "center" }}>Item Description</Text>
        </View>
        <View style={[styles.headerCell, styles.col3]}>
          <Text style={{ textAlign: "center" }}>Qty.</Text>
        </View>
        <View style={[styles.headerCell, ...priceCol]}>
          <Text style={{ textAlign: "center" }}>Unit Price</Text>
        </View>
        {hasDiscount && (
          <View style={[styles.headerCell, styles.col5]}>
            <Text style={{ textAlign: "center" }}>Total Discount</Text>
          </View>
        )}
        <View style={[styles.headerCell, ...amountCol, { borderRightWidth: 0 }]}>
          <Text style={{ textAlign: "center" }}>Amount Excluding VAT (Rs.)</Text>
        </View>
      </View>
      {items.map((item, index) => {
        const category = item.product.category.name

        return (
          <View style={styles.tableRow} wrap={false} key={item.id}>
            <Text style={[styles.tableCell, styles.col1]}>{index + 1}</Text>
            <View style={[styles.tableCell, ...descCol]}>
              <ProductText item={item} />
              {item.warrantyMonths > 0 && category.includes("Inverter") && (
                <Text>
                  Warranty Period - {printedWarranty(item.warrantyMonths)}
                  {"\n"}
                  (one-to-one replacement)
                </Text>
              )}
              {item.warrantyMonths > 0 && !category.includes("Inverter") && !isWarranty && (
                <Text>Warranty Period - {printedWarranty(item.warrantyMonths)}</Text>
              )}
            </View>
            <Text style={[styles.tableCell, styles.col3]}>{item.quantity}</Text>
            <Text style={[styles.tableCell, ...priceCol, { textAlign: "right" }]}>{formatNumber(item.unitPrice)}</Text>
            {hasDiscount && (
              <Text style={[styles.tableCell, styles.col5, { textAlign: "right" }]}>
                {item.discountType === "none" ? "-" : formatNumber(item.discountAmount)}
              </Text>
            )}
            <Text style={[styles.tableCell, ...amountCol, { textAlign: "right" }]}>{formatNumber(item.subtotal - item.discountAmount)}</Text>
          </View>
        )
      })}
      {charge && (
        <View style={styles.tableRow} wrap={false}>
          <Text style={[styles.tableCell, styles.col1]}>{items.length + 1}</Text>
          <Text style={[styles.tableCell, ...descCol]}>{charge.label}</Text>
          <Text style={[styles.tableCell, styles.col3]}>1</Text>
          <Text style={[styles.tableCell, ...priceCol, { textAlign: "right" }]}>{formatNumber(charge.amount)}</Text>
          {hasDiscount && <Text style={[styles.tableCell, styles.col5, { textAlign: "right" }]}>-</Text>}
          <Text style={[styles.tableCell, ...amountCol, { textAlign: "right" }]}>{formatNumber(charge.amount)}</Text>
        </View>
      )}
    </>
  )
}

interface InvoiceSumsProps {
  invoice: Pick<Invoice, "subtotal" | "discountTotal" | "taxTotal" | "grandTotal">
  vatRate: string
}

export function InvoiceSums({ invoice, vatRate }: InvoiceSumsProps) {
  const sums: [string, number][] = [
    ["Total Value of Supply", invoice.subtotal - invoice.discountTotal],
    [`VAT Amount (Total Value of Supply @ ${vatRate}%)`, invoice.taxTotal],
    ["Total Amount including VAT", invoice.grandTotal],
  ]

  return (
    <View>
      {sums.map(([label, value], index) => (
        // As in the old PDF, the first one may split.
        <View style={styles.tableRow} wrap={index === 0} key={label}>
          <Text style={[styles.tableCell, styles.col5, { textAlign: "left", width: "75%" }]}>{label}</Text>
          <Text
            style={[styles.tableCell, styles.col7, { borderLeftWidth: 0, textAlign: "right" }, index === sums.length - 1 ? { fontWeight: "bold" } : {}]}
          >
            Rs. {formatNumber(value)}
          </Text>
        </View>
      ))}
    </View>
  )
}

// The header of a repair's received items; its rows are in RepairInvoiceDocument (an imported one has none).
export function ReceivedItemsHeader() {
  return (
    <View style={styles.tableHeader}>
      <View style={[styles.headerCell, styles.col1]}>
        <Text style={{ textAlign: "center" }}>#</Text>
      </View>
      <View style={[styles.headerCell, styles.serviceColSku]}>
        <Text style={{ textAlign: "center" }}>SKU</Text>
      </View>
      <View style={[styles.headerCell, styles.serviceColModel]}>
        <Text style={{ textAlign: "center" }}>Model</Text>
      </View>
      <View style={[styles.headerCell, styles.serviceColCategory]}>
        <Text style={{ textAlign: "center" }}>Category</Text>
      </View>
      <View style={[styles.headerCell, styles.serviceColSerial, { borderRightWidth: 0 }]}>
        <Text style={{ textAlign: "center" }}>Serial Number</Text>
      </View>
    </View>
  )
}

export function ServiceSum({ label, value, isBold = false }: { label: string; value: number; isBold?: boolean }) {
  return (
    <View style={styles.tableRow} wrap={false}>
      <Text style={[styles.tableCell, styles.col5, styles.serviceLabel]}>{label}</Text>
      <Text style={[styles.tableCell, styles.col7, { borderLeftWidth: 0, textAlign: "right", fontSize: 11 }, isBold ? { fontWeight: "bold" } : {}]}>
        Rs. {formatNumber(value)}
      </Text>
    </View>
  )
}

// A package's own name isn't printed when it has panels.
function ProductText({ item }: { item: InvoiceItem }) {
  return (
    <>
      {item.product.category.name !== "System Package with Panels" && <Text>{item.description}</Text>}
      {item.product.description && <Text>{item.product.description}</Text>}
      <Text>{item.product.sku}</Text>
    </>
  )
}

// The serial numbers at the end; nothing when no unit was scanned.
function InvoiceSerials({ number, items, picks }: { number: string; items: InvoiceItem[]; picks: InvoiceSerialPick[] }) {
  // A product on two lines shares its units, so it is listed once.
  const scanned = items.filter(
    (item, index) =>
      picks.some((pick) => pick.productId === item.productId) && items.findIndex(({ productId }) => productId === item.productId) === index,
  )

  if (scanned.length === 0) return null

  return (
    <View>
      <Text style={styles.serialTitle}>Serial Numbers ({number})</Text>
      <Space height={5} />
      <View style={styles.serialTable}>
        <View style={styles.serialRow}>
          <Text style={styles.serialCell1}>Item</Text>
          <Text style={styles.serialCell2}>Serial Numbers</Text>
        </View>
        {scanned.map((item) => {
          const serials = picks
            .filter((pick) => pick.productId === item.productId)
            .map(({ serialItem }) => `${serialItem.serialNumber} ${accessoryText(item.product.category.name, serialItem.accessories)}`.trim())

          return (
            // A row may run over two pages: inside a View, so its padding at the end of one shrinks nothing above.
            <View key={item.id}>
              <View style={styles.serialRow}>
                {/* Lets a page end inside the row, above its text. */}
                <View style={styles.serialRowTop} />
                <View style={styles.serialCell1}>
                  <ProductText item={item} />
                </View>
                <View style={[styles.serialCell2, serialsFitOneRow(serials, "times", 9, serialRowWidth) ? styles.serialRowOfOne : {}]}>
                  {serials.map((serial, index) => (
                    <Text key={index} style={{ backgroundColor: "#eee", marginRight: 7, fontSize: 9 }}>
                      {serial}
                    </Text>
                  ))}
                </View>
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}

// Space under a block. At the end of a page it is cut there, and none of it goes to the next.
function Space({ height }: { height: number }) {
  return (
    <View>
      <View style={{ marginBottom: height }} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: {
    backgroundColor: "white",
    marginHorizontal: 30,
    fontSize: 9.5,
    paddingTop: 30,
    paddingBottom: 10,
    fontFamily: "TimesNewRoman",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    width: "90%",
  },
  logoSection: {
    width: "15%",
  },
  taxInvoiceHeaderContainer: {
    width: "90%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
    textAlign: "center",
  },
  taxInvoiceTitle: {
    fontSize: 16,
    fontWeight: "bold",
    textAlign: "center",
    width: "100%",
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
    width: "90%",
  },
  topField: {
    width: "48%",
  },
  label: {
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
  },
  value: {
    fontSize: 9,
  },
  supplierPurchaserRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
    width: "90%",
  },
  // The old supplierBox and purchaserBox, which were the same.
  box: {
    width: "48%",
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
  },
  boxLabel: {
    marginBottom: 2,
  },
  boxValue: {
    marginBottom: 2,
  },
  deliverySupplyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 10,
    width: "90%",
  },
  additionalInfo: {
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
    marginBottom: 12,
    minHeight: 40,
    width: "90%",
  },
  // How far below the banking block's top a page must reach to keep it whole: its height less the payment terms'.
  bankingMark: {
    position: "absolute",
    top: 49.8,
  },
  table: {
    width: "90%",
  },
  tableHeader: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    backgroundColor: "#ffffff",
    justifyContent: "space-between",
    borderRightWidth: 1,
    borderRightColor: "black",
    width: "100%",
  },
  headerCell: {
    borderLeftWidth: 1,
    borderColor: "black",
    paddingVertical: 5,
    fontWeight: "bold",
    textTransform: "capitalize",
    overflow: "hidden",
  },
  tableRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderTopWidth: 1,
    marginTop: -1,
    borderRightWidth: 1,
    borderRightColor: "black",
    marginLeft: "auto",
    width: "100%",
  },
  tableCell: {
    borderLeftWidth: 1,
    borderColor: "black",
    padding: 3,
  },
  col1: {
    width: "12%",
    textAlign: "center",
  },
  col2: {
    width: "30%",
  },
  col3: {
    width: "8%",
    textAlign: "center",
  },
  col4: {
    width: "15%",
  },
  col5: {
    width: "15%",
  },
  col7: {
    width: "20%",
  },
  serviceColSku: {
    width: "19%",
  },
  serviceColModel: {
    width: "25%",
  },
  serviceColCategory: {
    width: "25%",
  },
  serviceColSerial: {
    width: "19%",
  },
  // The old inline style of the service summary labels.
  serviceLabel: {
    textAlign: "left",
    width: "75%",
    fontWeight: "bold",
    textTransform: "uppercase",
    fontSize: 11,
  },
  bottomFields: {
    width: "90%",
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
    minHeight: 30,
  },
  h2: {
    textDecoration: "underline",
  },
  notes: {
    fontSize: 8.5,
  },
  notesText: {
    maxWidth: "90%",
  },
  pageNumber: {
    position: "absolute",
    right: 60,
    top: 20,
    fontSize: 9,
    color: "grey",
  },
  footer: {
    marginTop: 15,
    left: "27%",
  },
  serialTitle: {
    fontWeight: "bold",
    fontSize: 10,
    marginTop: 10,
  },
  serialTable: {
    width: "90%",
  },
  serialRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "black",
    padding: 3,
  },
  serialRowTop: {
    position: "absolute",
    top: 0,
  },
  serialCell1: {
    width: "30%",
  },
  serialCell2: {
    width: "70%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
  },
  // One row of serials is centred beside the item.
  serialRowOfOne: {
    alignContent: "stretch",
  },
})
