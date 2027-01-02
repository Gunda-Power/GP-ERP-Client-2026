import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { company } from "@/app/company"
import { accessoryText, serialsFitOneRow } from "@/pages/MoneyDocuments/Invoices/types"
import type { DeliveryNote } from "./types"

// The printed delivery note, ported point for point from the old system's PDF (GP-System-Client/src/components/
// deliveryNotes/deliverNotePdf.js), so it matches the old PDFs to the millimetre. One layout, printed twice: the
// customer copy and the warehouse copy differ only in the title. Keep the layout, styles and wording as they are there.
// Differences, because the data differs: the old `border: true` is a 1pt black border and its `fontWeight` is left out
// (the old react-pdf ignored both for the built-in Helvetica, so the old PDFs have neither); "Order Date" is the
// invoice's date; Dispatch Date prints as the old "DD-MM-YYYY" (empty until set).
// The company's details (app/company.ts), as this document lays them out.
const sender = {
  address: company.street,
  city: `${company.city}, ${company.country}`,
  vatRegistration: `VAT Registration No: ${company.vatNumber}`,
  tin: `TIN No: ${company.tin}`,
  tel: company.phones,
  web: `${company.email} / ${company.website}`,
}

// The width of the serials' cell: 70% of an A4 page less the page's and the row's padding.
const serialRowWidth = 367.7

export type Copy = "Customer" | "Warehouse"

// The old address was one line, with the country's name added; the page passes "" for the company's own country (useAddressCountry).
function documentAddress(customer: DeliveryNote["invoice"]["customer"], countryName: string) {
  const address = [customer.houseNumber, customer.street, customer.city, customer.district].filter(Boolean).join(", ")
  return [address, countryName].filter(Boolean).join(", ")
}

interface DeliveryNoteDocumentProps {
  note: DeliveryNote
  copy: Copy
  // "16-11-2026": the invoice's date, in the company's timezone.
  orderDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function DeliveryNoteDocument({ note, copy, orderDate, countryName }: DeliveryNoteDocumentProps) {
  const { invoice } = note
  const { customer } = invoice
  const verifier = note.itemVerifier?.name ?? note.oldItemVerifierName ?? ""
  const issuer = note.itemIssuer?.name ?? note.oldItemIssuerName ?? ""
  const serialsOf = (productId: string) => invoice.serialPicks.filter((pick) => pick.productId === productId)

  const hasSerials = invoice.items.some((item) => serialsOf(item.productId).length > 0)

  return (
    <Document title={`${note.deliveryNoteNumber} ${customer.name} (${copy} Copy)`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <View style={styles.logo}>
              {/* The old letterhead logo, from public/. */}
              <Image src="/document-logo.png" />
            </View>
            <View style={styles.sender}>
              <Text>{sender.address}</Text>
              <Text>{sender.city}</Text>
              <Text>{sender.tel}</Text>
              <Text>{company.email} / {company.website}</Text>
            </View>
          </View>
          <View style={{ marginLeft: "auto", minWidth: 225 }}>
            <Text style={{ marginBottom: 5, fontSize: 13 }}>Delivery Note - {copy} Copy</Text>
            <View style={styles.row}>
              <Text style={styles.cell1}>Order Date</Text>
              <Text style={styles.cell2}>{orderDate}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cell1}>Invoice No.</Text>
              <Text style={styles.cell2}>{invoice.invoiceNumber ?? ""}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cell1}>Delivery Note No.</Text>
              <Text style={styles.cell2}>{note.deliveryNoteNumber}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cell1}>Customer Code</Text>
              <Text style={styles.cell2}>{customer.code}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cell1}>Dispatch Date</Text>
              <Text style={styles.cell2}>{note.dispatchDate?.split("-").reverse().join("-") ?? ""}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cell1}>Delivery Method</Text>
              <Text style={styles.cell2}>{note.deliveryMethod ?? ""}</Text>
            </View>
          </View>
        </View>
        <View style={styles.fixedHeader} fixed></View>
        <View style={styles.billingAndDelivery}>
          <View>
            <Text style={{ fontSize: 9, marginTop: -15, marginBottom: 5 }}>Bill To: </Text>
            <View style={styles.customerInfo}>
              <Text>{customer.name}</Text>
              <Text>{documentAddress(customer, countryName)}</Text>
              <Text>{customer.phones.join(" / ")}</Text>
              <Text>{customer.email ?? ""}</Text>
            </View>
          </View>
          <View>
            <Text style={{ fontSize: 9, marginTop: -15, marginBottom: 5 }}>Deliver To: </Text>
            <View style={styles.customerInfo}>
              <Text style={{ fontSize: 8, marginBottom: 2 }}>[Name]</Text>
              <Text style={{ fontSize: 8, marginBottom: 2 }}>[Company Name]</Text>
              <Text style={{ fontSize: 8 }}>[Street Address]</Text>
            </View>
          </View>
        </View>
        <View style={styles.table}>
          <Text
            style={{
              borderTopWidth: 1,
              borderLeftWidth: 1,
              borderRightWidth: 1,
              borderColor: "black",
              marginLeft: "auto",
              width: "50%",
              textAlign: "center",
              padding: 2,
            }}
          >
            Customer to Complete
          </Text>
          <View style={styles.tableHeader}>
            <Text style={[styles.headerCell, styles.col1]}>#</Text>
            <Text style={[styles.headerCell, styles.col2]}>Item Description</Text>
            <Text style={[styles.headerCell, styles.col3]}>Ordered</Text>
            <Text style={[styles.headerCell, styles.col4]}>Received</Text>
            <Text style={[styles.headerCell, styles.col5, { borderRightWidth: 0 }]}>Remarks</Text>
          </View>
          {invoice.items.map((item, index) => (
            <View style={styles.tableRow} wrap={false} key={item.lineNo}>
              <Text style={[styles.tableCell, styles.col1]}>{index + 1}</Text>
              <View style={[styles.tableCell, styles.col2]}>
                <Text>{item.description}</Text>
                {item.product.description && <Text>{item.product.description}</Text>}
                <Text>{item.product.sku}</Text>
              </View>
              <Text style={[styles.tableCell, styles.col3]}>{item.quantity}</Text>
              <Text style={[styles.tableCell, styles.col4]}></Text>
              <Text style={[styles.tableCell, styles.col5]}></Text>
            </View>
          ))}
        </View>
        <View style={styles.signatureSection}>
          <View style={styles.signatureTableLeft}>
            <View style={styles.signatureGridRow}>
              <Text style={[styles.signatureGridCell, styles.signatureGridColLabel]}>#</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSign]}>Verifier</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSignLast]}>Issuer</Text>
            </View>
            <View style={styles.signatureGridRow}>
              <Text style={[styles.signatureGridCell, styles.signatureGridColLabel]}>Name</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSign]}>{verifier}</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSignLast]}>{issuer}</Text>
            </View>
            <View style={styles.signatureGridRow}>
              <Text style={[styles.signatureGridCell, styles.signatureGridColLabel]}>Date</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSign]}> </Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSignLast]}> </Text>
            </View>
            <View style={[styles.signatureGridRow, styles.signatureGridRowLast]}>
              <Text style={[styles.signatureGridCell, styles.signatureGridColLabel]}>Signature</Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSign]}> </Text>
              <Text style={[styles.signatureGridCell, styles.signatureGridColSignLast]}> </Text>
            </View>
          </View>
          <View style={styles.signatureTableRight}>
            <View style={styles.signatureReceiverRow}>
              <Text style={styles.signatureReceiverLabel}>Receiver&apos;s Name</Text>
              <Text style={styles.signatureReceiverValue}> </Text>
            </View>
            <View style={styles.signatureReceiverRow}>
              <Text style={styles.signatureReceiverLabel}>NIC No.</Text>
              <Text style={styles.signatureReceiverValue}> </Text>
            </View>
            <View style={styles.signatureReceiverRow}>
              <Text style={styles.signatureReceiverLabel}>Date</Text>
              <Text style={styles.signatureReceiverValue}> </Text>
            </View>
            <View style={[styles.signatureReceiverRow, styles.signatureReceiverRowLast]}>
              <Text style={styles.signatureReceiverLabel}>Signature</Text>
              <Text style={styles.signatureReceiverValue}> </Text>
            </View>
          </View>
        </View>
        <View style={styles.terms}>
          <Text style={{ textAlign: "center", fontSize: 10, marginBottom: 2 }}>Terms &amp; Conditions</Text>
          <Text style={{ fontSize: 9 }}>
            Upon receiving the goods, any product damages or shortages should be reported immediately to {company.legalName}.
          </Text>
        </View>
        {hasSerials && (
          <>
            <Text style={styles.serialTitle}>Serial Numbers ({note.deliveryNoteNumber})</Text>
            {/* The space under it. At the end of a page it is cut there, so the title stays. */}
            <View>
              <View style={{ marginBottom: 5 }} />
            </View>
            <View style={styles.serialTable}>
              <View style={styles.serialRow}>
                <Text style={styles.serialCell1}>Item</Text>
                <Text style={styles.serialCell2}>Serial Numbers</Text>
              </View>
              {invoice.items.map((item) => {
                const picks = serialsOf(item.productId)
                if (picks.length === 0) return null

                // Without an accessory the space stays at the end, as in the old PDF.
                const serials = picks.map(
                  ({ serialItem }) => `${serialItem.serialNumber} ${accessoryText(item.product.category.name, serialItem.accessories)}`,
                )

                return (
                  // A row may run over two pages: inside a View, so its padding at the end of one shrinks nothing above.
                  <View key={item.lineNo}>
                    <View style={styles.serialRow}>
                      {/* Lets a page end inside the row, above its text. */}
                      <View style={styles.serialRowTop} />
                      <View style={styles.serialCell1}>
                        <Text>{item.description}</Text>
                        {item.product.description && <Text style={{ fontSize: 9 }}>{item.product.description}</Text>}
                        <Text>{item.product.sku}</Text>
                      </View>
                      <View style={[styles.serialCell2, serialsFitOneRow(serials, "helvetica", 10, serialRowWidth) ? styles.serialRowOfOne : {}]}>
                        {serials.map((serial, serialIndex) => (
                          <Text key={serialIndex} style={{ backgroundColor: "#eee", marginRight: 7, marginBottom: 3, fontSize: 10 }}>
                            {serial}
                          </Text>
                        ))}
                      </View>
                    </View>
                  </View>
                )
              })}
            </View>
          </>
        )}
        <Text style={styles.pageNumber} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </Page>
    </Document>
  )
}

// Same names and values as the old deliverNotePdf.js styles.
const styles = StyleSheet.create({
  page: {
    backgroundColor: "white",
    paddingHorizontal: 30,
    fontSize: 12,
    width: "100%",
  },
  header: {
    flexDirection: "row",
    marginTop: 30,
  },
  fixedHeader: {
    marginTop: 40,
  },
  logo: {
    width: "50%",
    marginBottom: 30,
  },
  sender: {
    fontSize: 10,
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
    paddingLeft: 65,
    marginLeft: "auto",
  },
  billingAndDelivery: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  customerInfo: {
    borderWidth: 1,
    borderColor: "black",
    borderRadius: 3,
    padding: 15,
    width: 225,
    fontSize: 10,
  },
  table: {
    marginTop: 25,
    width: "100%",
  },
  col1: {
    width: "5%",
  },
  col2: {
    width: "35%",
  },
  col3: {
    width: "10%",
  },
  col4: {
    width: "15%",
  },
  col5: {
    width: "35%",
  },
  tableHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "black",
    backgroundColor: "#f2f2f2",
    borderRightWidth: 1,
    borderRightColor: "black",
  },
  headerCell: {
    borderRightWidth: 1,
    borderLeftWidth: 1,
    borderColor: "black",
    borderRightColor: "#f2f2f2",
    padding: 6,
    textTransform: "capitalize",
    fontSize: 8,
  },
  tableRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderTopWidth: 1,
    borderColor: "black",
    marginTop: -1,
    borderRightWidth: 1,
    borderRightColor: "black",
  },
  tableCell: {
    borderLeftWidth: 1,
    borderColor: "black",
    padding: 6,
    fontSize: 10,
  },
  signatureSection: {
    flexDirection: "row",
    width: "100%",
    marginTop: 30,
    justifyContent: "space-between",
  },
  signatureTableLeft: {
    width: "55%",
    borderWidth: 1,
    borderColor: "black",
  },
  signatureTableRight: {
    width: "40%",
    borderWidth: 1,
    borderColor: "black",
  },
  signatureGridRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "black",
    minHeight: 15,
  },
  signatureGridRowLast: {
    borderBottomWidth: 0,
  },
  signatureGridCell: {
    padding: 2,
    fontSize: 8,
    borderRightWidth: 1,
    borderRightColor: "black",
  },
  signatureGridColLabel: {
    width: "22%",
  },
  signatureGridColSign: {
    width: "39%",
  },
  signatureGridColSignLast: {
    width: "39%",
    borderRightWidth: 0,
  },
  signatureReceiverRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "black",
    minHeight: 15,
  },
  signatureReceiverRowLast: {
    borderBottomWidth: 0,
  },
  signatureReceiverLabel: {
    width: "36%",
    padding: 2,
    fontSize: 8,
    borderRightWidth: 1,
    borderRightColor: "black",
  },
  signatureReceiverValue: {
    flexGrow: 1,
    padding: 2,
    fontSize: 8,
  },
  terms: {
    padding: 3,
    borderWidth: 1,
    borderColor: "black",
    marginTop: 20,
  },
  pageNumber: {
    position: "absolute",
    right: 30,
    top: 20,
    fontSize: 9,
    color: "grey",
  },
  serialTitle: {
    fontSize: 16,
    marginTop: 15,
  },
  serialTable: {
    width: "100%",
  },
  serialRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "black",
    padding: 5,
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
})
