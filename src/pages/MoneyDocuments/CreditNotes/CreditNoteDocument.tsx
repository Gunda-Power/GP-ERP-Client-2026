import { StyleSheet, Text, View } from "@react-pdf/renderer"
import { accessoryText, serialsFitOneRow } from "@/pages/MoneyDocuments/Invoices/types"
import { QuotationPage, QuotationSum } from "@/pages/MoneyDocuments/Quotations/QuotationDocument"
import { invoiceNumberOf, type CreditNote } from "./types"

// The printed credit note, an exact copy of the old system's (GP-System-Client/src/components/pdfGenerator.js, document
// "creditNote"): the quotation's letterhead, its own table and the serial numbers. Keep the layout, styles and wording as
// they are there. The amounts are the server's. It prints once approved.

// 1234.5 → "1,234.50"
const formatNumber = (value: number) => value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")

// The width of the serials' cell: 70% of the list, which is 90% of the page less its margins, less the row's padding.
const serialRowWidth = 333

// VAT applies from 8 January 2024, as in the old system.
const VAT_FROM = "2024-01-08"

interface CreditNoteDocumentProps {
  note: CreditNote
  // "2026-12-29": the day it was approved, in the company timezone.
  noteDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function CreditNoteDocument({ note, noteDate, countryName }: CreditNoteDocumentProps) {
  const { customer, items } = note

  const isVatApplicable = noteDate >= VAT_FROM

  const hasDiscounts = items.some((item) => item.discountAmount > 0)

  // The old Subtotal is the lines after their discounts, before VAT.
  const afterDiscounts = note.subtotal - note.discountTotal

  // Lines can have different rates, so every rate on the credit note is named.
  const vatRate = [...new Set(items.map((item) => item.taxRate))].join("% / ")

  const returned = items.filter((item) => item.serialItems.length > 0)

  const info: [string, string][] = [
    ["Date", noteDate.split("-").reverse().join("-")],
    ["Credit Note No.", note.creditNoteNumber],
    ["Invoice No.", invoiceNumberOf(note)],
    ["Customer Code", customer.code],
    ["Customer VAT No.", (isVatApplicable && customer.vatNumber) || "-"],
  ]

  return (
    <QuotationPage
      name={`${note.creditNoteNumber} ${customer.name}`}
      title={`${isVatApplicable ? "TAX" : ""} CREDIT NOTE `}
      info={info}
      customer={customer}
      countryName={countryName}
      isVatApplicable={isVatApplicable}
    >
      <View style={styles.table}>
        <View style={styles.tableHeader}>
          <View style={[styles.headerCell, styles.col1]}>
            <Text style={styles.center}>#</Text>
          </View>
          <View style={[styles.headerCell, styles.col2, { width: hasDiscounts ? "26%" : "42%" }]}>
            <Text style={styles.center}>Item Description</Text>
          </View>
          <View style={[styles.headerCell, styles.col3]}>
            <Text style={styles.center}>Qty.</Text>
          </View>
          <View style={[styles.headerCell, styles.col4]}>
            <Text style={styles.center}>Unit Price (LKR)</Text>
          </View>
          {hasDiscounts && (
            <View style={[styles.headerCell, styles.col7]}>
              <Text style={styles.center}>Total Discount (LKR)</Text>
            </View>
          )}
          <View style={[styles.headerCell, styles.col8, { borderRightWidth: 0 }]}>
            <Text style={styles.center}>Amount (LKR)</Text>
          </View>
        </View>
        {items.map((item, index) => (
          <View style={styles.tableRow} wrap={false} key={item.id}>
            <View style={[styles.tableCell, styles.col1]}>
              <Text style={styles.center}>{index + 1}</Text>
            </View>
            <View style={[styles.tableCell, styles.col2, { width: hasDiscounts ? "26%" : "42%" }]}>
              <Text>{item.description}</Text>
              {item.product?.description && <Text>{item.product.description}</Text>}
              {item.product && <Text>{item.product.sku}</Text>}
            </View>
            <View style={[styles.tableCell, styles.col3]}>
              {/* An amount only credits no units. */}
              <Text style={styles.center}>{item.quantity || "-"}</Text>
            </View>
            <View style={[styles.tableCell, styles.col4]}>
              <Text style={styles.right}>{formatNumber(item.unitPrice)}</Text>
            </View>
            {hasDiscounts && (
              <View style={[styles.tableCell, styles.col7]}>
                <Text style={styles.right}>{item.discountAmount ? formatNumber(item.discountAmount) : "-"}</Text>
              </View>
            )}
            <View style={[styles.tableCell, styles.col8]}>
              <Text style={styles.right}>{formatNumber(item.subtotal - item.discountAmount)}</Text>
            </View>
          </View>
        ))}
        {items.length > 0 &&
          (isVatApplicable ? (
            <View>
              <QuotationSum isFirst label="Subtotal" value={afterDiscounts} />
              <QuotationSum label={`${vatRate}% VAT`} value={note.taxTotal} />
              <QuotationSum label="Total" value={note.grandTotal} />
            </View>
          ) : (
            <QuotationSum label="Total" value={afterDiscounts} />
          ))}
      </View>
      {returned.length > 0 && (
        <View style={{ marginTop: 30, width: "90%" }}>
          <Text style={styles.serialTitle}>Serial Numbers ({note.creditNoteNumber})</Text>
          {/* The space under it. At the end of a page it is cut there, so the title stays. */}
          <View>
            <View style={{ marginBottom: 5 }} />
          </View>
          <View>
            <View style={styles.serialRow}>
              <Text style={styles.serialCell1}>Item</Text>
              <Text style={styles.serialCell2}>Serial Numbers</Text>
            </View>
            {returned.map((item) => {
              // Without an accessory the space stays at the end, as in the old PDF.
              const serials = item.serialItems.map(
                ({ serialItem }) => `${serialItem.serialNumber} ${accessoryText(item.product?.category.name ?? "", serialItem.accessories)}`,
              )

              return (
                // A row may run over two pages: inside a View, so its padding at the end of one shrinks nothing above.
                <View key={item.id}>
                  <View style={styles.serialRow}>
                    {/* Lets a page end inside the row, above its text. */}
                    <View style={styles.serialRowTop} />
                    <View style={styles.serialCell1}>
                      <Text>{item.description}</Text>
                      {item.product?.description && <Text style={{ fontSize: 9 }}>{item.product.description}</Text>}
                      {item.product && <Text style={{ fontSize: 10 }}>{item.product.sku}</Text>}
                    </View>
                    <View style={[styles.serialCell2, serialsFitOneRow(serials, "helvetica", 10, serialRowWidth) ? styles.serialRowOfOne : {}]}>
                      {serials.map((serial, index) => (
                        <Text key={index} style={{ backgroundColor: "#eee", marginRight: 7, marginBottom: 3, fontSize: 10 }}>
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
      )}
      <View style={styles.notes}>
        {/* Lets a page end right above the footer without repeating the space above it on the next. */}
        <View />
        <Text style={styles.footer}>This is a system generated CreditNote. Signature is not required.</Text>
      </View>
    </QuotationPage>
  )
}

// Same values as the old pdfGenerator.js styles (its cn* columns), without its fontWeight, which the old react-pdf ignored.
const styles = StyleSheet.create({
  table: {
    marginTop: 15,
    width: "90%",
  },
  tableHeader: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    backgroundColor: "#f2f2f2",
    justifyContent: "flex-start",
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
    justifyContent: "flex-start",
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
  col1: {
    width: "8%",
  },
  col2: {
    flexGrow: 1,
    flexBasis: 0,
  },
  col3: {
    width: "12%",
  },
  col4: {
    width: "18%",
  },
  col7: {
    width: "16%",
  },
  col8: {
    width: "20%",
  },
  center: {
    textAlign: "center",
    width: "100%",
  },
  right: {
    textAlign: "right",
    width: "100%",
  },
  serialTitle: {
    fontSize: 12,
    marginTop: 10,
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
    marginRight: 10,
  },
  // As wide as in the old PDF, which let it run past the row by the first cell's margin.
  serialCell2: {
    width: "70%",
    marginRight: -10,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
  },
  // One row of serials is centred beside the item, less their 3pt bottom margin.
  serialRowOfOne: {
    alignContent: "stretch",
    paddingBottom: 3,
  },
  notes: {
    marginTop: 15,
    fontSize: 8,
  },
  footer: {
    marginTop: 15,
    left: "27%",
  },
})
