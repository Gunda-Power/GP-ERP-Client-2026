import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { company } from "@/app/company"
import type { DocumentCustomer } from "@/pages/MoneyDocuments/Quotations/types"
import type { AfterSalesQuotationDetail, AfterSalesQuotationSummary, QuotedJob } from "./types"

// The printed quotation of a repair or a warranty claim: the sales quotation's layout (pages/Quotations/
// QuotationDocument.tsx), so customers get the same document. Before the lines it prints the units it is about, as the
// old system's service quotation did; the charge is one more line. The amounts are the server's. Used by
// RepairQuotationDocument and WarrantyQuotationDocument.
// The company's details (app/company.ts), as this document lays them out.
const sender = {
  address: company.street,
  city: `${company.city}, ${company.country}`,
  vatRegistration: `VAT Registration No: ${company.vatNumber}`,
  tin: `TIN No: ${company.tin}`,
  tel: company.phones,
  web: `${company.email} / ${company.website}`,
}

const warrantyTerms = [
  "* Invoice / Warranty card must be produced for warranty claims.",
  `* For warranty claims, contact ${company.legalName} on ${company.warrantyPhones}`,
  "* Good sold are not refundable / returned or exchangeable under any circumstances.",
  "* Wear and tear on wiring, scratches, stains, etc..that do not affect the function of goods, wiring & other accessories on equipment cannot be claimed under warranty.",
  `* Natural perils, misuse of equipment, burnt marks, repairs made by 3rd party other than ${company.legalName}. and any tampering or misuse of equipment renders the warranty void.`,
  `* Installers and End Consumers are advised to insure the Solar System under "General Insurance Policy", as under no circumstances will ${company.legalName} be liable for consequential, special, direct/indirect, incidental, punitive damages, losses or expenses occurred in any such situations.`,
  `* Anyone installing batteries that are not compatible with Solis will take the risk of warranty not being honored by the manufacturer company. Similarly we ${company.name} will also not issue replacements if Manufacturer does not advice us to offer this.`,
]

// `validUntil` replaces the usual three days.
const paymentTerms = (validUntil: string | null) => [
  validUntil ? `* This quotation is valid until ${formatDate(validUntil)}.` : "* This quotation is only valid for 3 days.",
  `* Cheques should be made payable to - ${company.legalName}`,
  `* Forward scanned copy of direct bank deposit slip to : ${company.email}`,
  `* For any queries contact our Accountant on email - ${company.email}`,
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

// The old address was one line, with the country's name added; the page passes "" for the company's own country (useAddressCountry).
function documentAddress(customer: DocumentCustomer, countryName: string) {
  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")

  return [address, countryName].filter(Boolean).join(", ")
}

interface QuotationPaperProps {
  quotation: Omit<AfterSalesQuotationSummary, "customer"> & AfterSalesQuotationDetail
  job: QuotedJob
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function QuotationPaper({ quotation, job, countryName }: QuotationPaperProps) {
  const { customer, items } = quotation

  // Only imported ones have discounts.
  const hasDiscounts = items.some((item) => item.discountType !== "none")

  const descCol = hasDiscounts ? styles.qCol2 : styles.qCol2Wide

  const summaryLabelWidth = "78%"

  const afterDiscounts = quotation.subtotal - quotation.discountTotal

  const vatRate = quotation.serviceTaxRate ?? items[0]?.taxRate ?? 0

  const info: [string, string][] = [
    ["Date", formatDate(quotation.quotationDate)],
    ["Quotation No.", quotation.quotationNumber],
    ...job.references.map((reference): [string, string] => [reference.label, reference.number]),
    ["Customer Code", customer.code],
    ["Customer VAT No.", customer.vatNumber || "-"],
  ]

  const summaryRow = (label: string, value: number) => (
    <View style={[styles.tableRow, styles.quoteTable]} wrap={false}>
      <View style={[styles.tableCell, { width: summaryLabelWidth }]}>
        <Text style={styles.summaryLabel}>{label}</Text>
      </View>
      <View style={[styles.tableCell, styles.qCol8, { borderLeftWidth: 0 }]}>
        <Text style={styles.summaryValue}>Rs. {formatNumber(value)}</Text>
      </View>
    </View>
  )

  return (
    <Document title={`${quotation.quotationNumber} ${customer.name}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Image src="/document-logo.png" />
        </View>
        <View style={styles.infoHeader}>
          <View>
            <View style={styles.sender}>
              <Text>{sender.address}</Text>
              <Text>{sender.city}</Text>
              <Text>{sender.vatRegistration}</Text>
              <Text>{sender.tin}</Text>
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
            <Text style={{ marginBottom: 5, fontSize: 15 }}>QUOTATION</Text>
            {info.map(([label, value]) => (
              <View key={label} style={styles.row}>
                <Text style={styles.cell1}>{label}</Text>
                <Text style={styles.cell2}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
        {job.units.length > 0 && (
          <View style={styles.table}>
            <View style={[styles.tableHeader, styles.quoteTable]}>
              <Text style={[styles.headerCell, styles.qCol1]}>#</Text>
              <Text style={[styles.headerCell, { width: "56%" }]}>{job.unitsHeading}</Text>
              <Text style={[styles.headerCell, { width: "40%", borderRightWidth: 0 }]}>Serial Number</Text>
            </View>
            {job.units.map((unit, index) => (
              <View style={[styles.tableRow, styles.quoteTable]} wrap={false} key={index}>
                <Text style={[styles.tableCell, styles.qCol1]}>{index + 1}</Text>
                <Text style={[styles.tableCell, { width: "56%" }]}>{unit.model}</Text>
                <Text style={[styles.tableCell, { width: "40%" }]}>{unit.serialNumber ?? "-"}</Text>
              </View>
            ))}
          </View>
        )}
        {job.details.map(([label, value]) => (
          <Text key={label} style={{ marginTop: 5, fontSize: 9, width: "90%" }}>
            {label}: {value}
          </Text>
        ))}
        <View style={styles.table}>
          <View style={[styles.tableHeader, styles.quoteTable]}>
            <Text style={[styles.headerCell, styles.qCol1]}>#</Text>
            <Text style={[styles.headerCell, descCol]}>Item Description</Text>
            <Text style={[styles.headerCell, styles.qCol4]}>Qty.</Text>
            <Text style={[styles.headerCell, styles.qCol5]}>Unit Price (LKR)</Text>
            {hasDiscounts && <Text style={[styles.headerCell, styles.qCol7]}>Total Discount (LKR)</Text>}
            <Text style={[styles.headerCell, styles.qCol8, { borderRightWidth: 0 }]}>Amount (LKR)</Text>
          </View>
          {items.map((item, index) => (
            <View style={[styles.tableRow, styles.quoteTable]} wrap={false} key={item.id}>
              <Text style={[styles.tableCell, styles.qCol1]}>{index + 1}</Text>
              <View style={[styles.tableCell, descCol]}>
                <Text>{item.description}</Text>
                <Text>{item.product.sku}</Text>
              </View>
              <Text style={[styles.tableCell, styles.qCol4]}>{item.quantity}</Text>
              <Text style={[styles.tableCell, styles.qCol5]}>{formatNumber(item.unitPrice)}</Text>
              {hasDiscounts && (
                <Text style={[styles.tableCell, styles.qCol7]}>{item.discountType === "none" ? "-" : formatNumber(item.discountAmount)}</Text>
              )}
              <Text style={[styles.tableCell, styles.qCol8]}>{formatNumber(item.subtotal - item.discountAmount)}</Text>
            </View>
          ))}
          {quotation.serviceCharge !== null && (
            <View style={[styles.tableRow, styles.quoteTable]} wrap={false}>
              <Text style={[styles.tableCell, styles.qCol1]}>{items.length + 1}</Text>
              <Text style={[styles.tableCell, descCol]}>{job.chargeLabel}</Text>
              <Text style={[styles.tableCell, styles.qCol4]}>1</Text>
              <Text style={[styles.tableCell, styles.qCol5]}>{formatNumber(quotation.serviceCharge)}</Text>
              {hasDiscounts && <Text style={[styles.tableCell, styles.qCol7]}>-</Text>}
              <Text style={[styles.tableCell, styles.qCol8]}>{formatNumber(quotation.serviceCharge)}</Text>
            </View>
          )}
          {summaryRow("Subtotal", afterDiscounts)}
          {summaryRow(`${vatRate}% VAT`, quotation.taxTotal)}
          {summaryRow("Total", quotation.grandTotal)}
        </View>
        <View style={styles.notes}>
          {quotation.terms && (
            <View>
              <Text style={styles.h2}>Terms</Text>
              <Text style={[styles.notesText, { marginBottom: 10 }]}>{quotation.terms}</Text>
            </View>
          )}
          <View wrap={false}>
            <Text style={styles.h2}>Terms and Conditions: Warranty</Text>
            <Text>* Warranty covers manufacturing defects only.</Text>
            {warrantyTerms.map((line) => (
              <Text key={line} style={styles.notesText}>
                {line}
              </Text>
            ))}
          </View>
          <View wrap={false}>
            <Text style={[styles.h2, { marginTop: 10 }]}>Terms and Conditions: Payment</Text>
            {paymentTerms(quotation.validUntil).map((line) => (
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
          <Text style={styles.footer}>This is a system generated quotation. Signature is not required.</Text>
        </View>
        <Text style={styles.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  )
}

// The sales quotation's styles (QuotationDocument.tsx), without its image column.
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
  // # + description + qty + price + discount + amount = 100%
  qCol1: {
    width: "4%",
  },
  qCol2: {
    width: "35%",
  },
  qCol2Wide: {
    width: "50%",
  },
  qCol4: {
    width: "6%",
    textAlign: "center",
  },
  qCol5: {
    width: "18%",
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
  quoteTable: {
    justifyContent: "flex-start",
  },
  summaryLabel: {
    textAlign: "right",
    width: "100%",
    textTransform: "uppercase",
    fontSize: 11,
  },
  summaryValue: {
    textAlign: "right",
    width: "100%",
    fontSize: 11,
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
