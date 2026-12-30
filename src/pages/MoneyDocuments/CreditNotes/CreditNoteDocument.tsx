import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import type { InvoiceCustomer } from "@/pages/MoneyDocuments/Invoices/types"
import { amountInWords, supplier } from "@/pages/MoneyDocuments/RepairInvoices/types"
import { invoiceNumberOf, type CreditNote } from "./types"

// The printed credit note, in the tax invoice's layout (Invoices/InvoiceDocument.tsx), so a customer sees the same
// document as the invoice it gives back on. It prints once approved. The amounts are the server's.
Font.register({
  family: "TimesNewRoman",
  fonts: [{ src: "/fonts/times-new-roman.ttf" }, { src: "/fonts/times-new-roman-bold.ttf", fontWeight: "bold" }],
})

// 1234.5 → "1,234.50"
const formatNumber = (value: number) => value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")

// The page passes "" for the company's own country (useAddressCountry).
function documentAddress(customer: InvoiceCustomer, countryName: string) {
  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")

  return [address, countryName].filter(Boolean).join(", ")
}

interface CreditNoteDocumentProps {
  note: CreditNote
  // "12/29/2026": the day it was approved, in the company timezone.
  noteDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function CreditNoteDocument({ note, noteDate, countryName }: CreditNoteDocumentProps) {
  const { customer, items } = note

  // Lines can have different rates, so every rate on the credit note is named.
  const vatRate = [...new Set(items.map((item) => item.taxRate))].join("% / ")

  const purchaserTin = customer.tinNumber || customer.vatNumber?.split("-")[0] || "N/A"

  const summaryRow = (label: string, value: number, bold = false) => (
    <View style={styles.tableRow} wrap={false}>
      <Text style={[styles.tableCell, styles.col5, { textAlign: "left", width: "80%" }]}>{label}</Text>
      <Text style={[styles.tableCell, styles.col7, { borderLeftWidth: 0, textAlign: "right" }, bold ? { fontWeight: "bold" } : {}]}>
        Rs. {formatNumber(value)}
      </Text>
    </View>
  )

  return (
    <Document title={`${note.creditNoteNumber} ${customer.name}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          <View style={styles.logoSection}>
            <Image src="/invoice-logo.png" />
          </View>
        </View>
        <View style={styles.taxInvoiceHeaderContainer}>
          <Text style={styles.taxInvoiceTitle}>TAX CREDIT NOTE</Text>
        </View>
        <View style={styles.topRow}>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Date of Credit Note: <Text style={styles.value}>{noteDate}</Text>
            </Text>
          </View>
          <View style={styles.topField}>
            <Text style={styles.label}>
              Credit Note No.: <Text style={styles.value}>{note.creditNoteNumber}</Text>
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
        <View style={styles.additionalInfo}>
          <Text>Additional Information: </Text>
          <Text style={styles.value}>* Customer Code: {customer.code}</Text>
          <Text style={styles.value}>* Tax Invoice No.: {invoiceNumberOf(note)}</Text>
          {note.reason && <Text style={styles.value}>* Reason: {note.reason}</Text>}
        </View>
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <View style={[styles.headerCell, styles.col1]}>
              <Text style={{ textAlign: "center" }}>Reference</Text>
            </View>
            <View style={[styles.headerCell, styles.col2]}>
              <Text style={{ textAlign: "center" }}>Item Description</Text>
            </View>
            <View style={[styles.headerCell, styles.col3]}>
              <Text style={{ textAlign: "center" }}>Qty.</Text>
            </View>
            <View style={[styles.headerCell, styles.col5]}>
              <Text style={{ textAlign: "center" }}>Discount</Text>
            </View>
            <View style={[styles.headerCell, styles.col7, { borderRightWidth: 0 }]}>
              <Text style={{ textAlign: "center" }}>Amount Excluding VAT (Rs.)</Text>
            </View>
          </View>
          {items.map((item) => (
            // A line with many serials may run onto the next page.
            <View style={styles.tableRow} wrap={item.serialItems.length > 20} key={item.id}>
              <Text style={[styles.tableCell, styles.col1]}>{item.lineNo}</Text>
              <View style={[styles.tableCell, styles.col2]}>
                <Text>{item.description}</Text>
                {item.serialItems.length > 0 && <Text>S/N: {item.serialItems.map(({ serialItem }) => serialItem.serialNumber).join(", ")}</Text>}
              </View>
              <Text style={[styles.tableCell, styles.col3]}>{item.quantity || "-"}</Text>
              <Text style={[styles.tableCell, styles.col5, { textAlign: "right" }]}>{item.discountAmount ? formatNumber(item.discountAmount) : "-"}</Text>
              <Text style={[styles.tableCell, styles.col7, { textAlign: "right" }]}>{formatNumber(item.subtotal - item.discountAmount)}</Text>
            </View>
          ))}
          {summaryRow("Total Value Credited", note.subtotal - note.discountTotal)}
          {summaryRow(`VAT Amount (Total Value Credited @ ${vatRate}%)`, note.taxTotal)}
          {summaryRow("Total Amount including VAT", note.grandTotal, true)}
        </View>
        <View style={styles.bottomFields}>
          <Text style={styles.bottomField}>
            Total Amount in words: <Text style={{ fontWeight: "bold" }}>{amountInWords(note.grandTotal)}</Text>
          </Text>
        </View>
        <Text style={styles.footer}>This is a system generated credit note. Signature is not required.</Text>
        <Text style={styles.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  )
}

// The tax invoice's styles (Invoices/InvoiceDocument.tsx), only the ones used.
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
  additionalInfo: {
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
    marginBottom: 12,
    minHeight: 40,
    width: "90%",
  },
  table: {
    marginBottom: 12,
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
    width: "45%",
  },
  col3: {
    width: "8%",
    textAlign: "center",
  },
  col5: {
    width: "15%",
  },
  col7: {
    width: "20%",
  },
  bottomFields: {
    width: "90%",
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "black",
    padding: 5,
    minHeight: 30,
  },
  bottomField: {
    marginBottom: 3,
  },
  pageNumber: {
    position: "absolute",
    right: 60,
    top: 20,
    fontSize: 9,
    color: "grey",
  },
  footer: {
    marginVertical: 15,
    left: "27%",
  },
})
