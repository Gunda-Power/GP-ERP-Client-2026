import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { ReportPdfHeader, type ReportPdfDetail } from "@/pages/Reports/ReportPdfHeader"
import type { ItemReport } from "./types"

const columns = [
  { header: "Invoice No.", width: "14%" },
  { header: "Date", width: "9%" },
  { header: "Customer", width: "20%" },
  { header: "SKU", width: "12%" },
  { header: "Product name", width: "21%" },
  { header: "Qty", width: "5%", right: true },
  { header: "Price", width: "9%", right: true },
  { header: "Line total", width: "10%", right: true },
]

const styles = StyleSheet.create({
  page: { padding: 28, fontSize: 8, fontFamily: "Helvetica" },
  totals: { flexDirection: "row", gap: 16, marginVertical: 10 },
  totalLabel: { color: "#555555" },
  totalValue: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#cccccc", paddingVertical: 3 },
  head: { fontFamily: "Helvetica-Bold", backgroundColor: "#eeeeee" },
  cell: { paddingHorizontal: 3 },
})

interface ItemReportDocumentProps {
  report: ItemReport
  details: ReportPdfDetail[]
  format: { money: (value: number) => string; date: (iso: string) => string }
}

export function ItemReportDocument({ report, details, format }: ItemReportDocumentProps) {
  const totals = [
    { label: "Lines", value: report.totals.lines.toLocaleString() },
    { label: "Quantity", value: report.totals.quantity.toLocaleString() },
    { label: "Sub total", value: format.money(report.totals.subtotal) },
    { label: "Discount", value: format.money(report.totals.discount) },
    { label: "VAT", value: format.money(report.totals.vat) },
    { label: "Total", value: format.money(report.totals.total) },
    { label: `Credit notes (${report.creditNotes.totals.quantity.toLocaleString()} returned)`, value: format.money(-report.creditNotes.totals.total || 0) },
    { label: `Total less credit notes (qty ${report.net.quantity.toLocaleString()})`, value: format.money(report.net.total) },
  ]
  return (
    <Document title="Item report">
      <Page size="A4" orientation="landscape" style={styles.page}>
        <ReportPdfHeader title="Item report" details={details} />
        <View style={styles.totals}>
          {totals.map((total) => (
            <View key={total.label}>
              <Text style={styles.totalLabel}>{total.label}</Text>
              <Text style={styles.totalValue}>{total.value}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.row, styles.head]} fixed>
          {columns.map((column) => (
            <Text key={column.header} style={[styles.cell, { width: column.width, textAlign: column.right ? "right" : "left" }]}>
              {column.header}
            </Text>
          ))}
        </View>
        {report.rows.map((row) => {
          const cells = [
            row.invoiceNumber,
            format.date(row.finalizedAt),
            row.customerName,
            row.sku,
            row.productName,
            row.quantity.toLocaleString(),
            format.money(row.unitPrice),
            format.money(row.lineTotal),
          ]
          return (
            <View key={row.id} style={styles.row} wrap={false}>
              {cells.map((cell, index) => (
                <Text key={columns[index].header} style={[styles.cell, { width: columns[index].width, textAlign: columns[index].right ? "right" : "left" }]}>
                  {cell}
                </Text>
              ))}
            </View>
          )
        })}
        {report.creditNotes.rows.length > 0 && (
          <View style={{ marginTop: 14 }}>
            <Text style={styles.totalValue}>Credit note lines approved in the period</Text>
            {report.creditNotes.rows.map((row) => (
              <View key={row.id} style={styles.row} wrap={false}>
                <Text style={[styles.cell, { width: "14%" }]}>{row.creditNoteNumber}</Text>
                <Text style={[styles.cell, { width: "14%" }]}>{row.invoiceNumber}</Text>
                <Text style={[styles.cell, { width: "9%" }]}>{format.date(row.date)}</Text>
                <Text style={[styles.cell, { width: "18%" }]}>{row.customerName}</Text>
                <Text style={[styles.cell, { width: "12%" }]}>{row.sku}</Text>
                <Text style={[styles.cell, { width: "18%" }]}>{row.productName}</Text>
                <Text style={[styles.cell, { width: "5%", textAlign: "right" }]}>{(-row.quantity || 0).toLocaleString()}</Text>
                <Text style={[styles.cell, { width: "10%", textAlign: "right" }]}>{format.money(-row.lineTotal || 0)}</Text>
              </View>
            ))}
          </View>
        )}
      </Page>
    </Document>
  )
}
