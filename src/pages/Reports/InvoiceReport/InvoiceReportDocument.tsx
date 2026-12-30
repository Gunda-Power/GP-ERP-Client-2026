import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer"
import { ReportPdfHeader, type ReportPdfDetail } from "@/pages/Reports/ReportPdfHeader"
import { typeLabels as creditNoteTypeLabels } from "@/pages/MoneyDocuments/CreditNotes/types"
import { paymentMethodLabels, statusLabels } from "@/pages/MoneyDocuments/Invoices/types"
import { invoiceTypeLabels, type InvoiceReport } from "./types"

const columns = [
  { header: "Invoice No.", width: "15%" },
  { header: "Type", width: "7%" },
  { header: "Date", width: "9%" },
  { header: "Status", width: "11%" },
  { header: "Customer", width: "18%" },
  { header: "Sales person", width: "11%" },
  { header: "Branch", width: "8%" },
  { header: "Payment", width: "9%" },
  { header: "Total", width: "13%", right: true },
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

interface InvoiceReportDocumentProps {
  report: InvoiceReport
  details: ReportPdfDetail[]
  format: { money: (value: number) => string; date: (iso: string) => string }
}

export function InvoiceReportDocument({ report, details, format }: InvoiceReportDocumentProps) {
  const totals = [
    { label: "Invoices", value: report.totals.invoices.toLocaleString() },
    { label: "Discount", value: format.money(report.totals.discount) },
    { label: "VAT", value: format.money(report.totals.vat) },
    { label: "Total", value: format.money(report.totals.total) },
    ...(report.cancelled
      ? [{ label: `Cancelled since (${report.cancelled.invoices.toLocaleString()})`, value: format.money(report.cancelled.total) }]
      : []),
    ...(report.creditNotes && report.net
      ? [
          { label: `Credit notes (${report.creditNotes.totals.creditNotes.toLocaleString()})`, value: format.money(-report.creditNotes.totals.total || 0) },
          { label: "Total less credit notes", value: format.money(report.net.total) },
        ]
      : []),
  ]
  return (
    <Document title="Invoice report">
      <Page size="A4" orientation="landscape" style={styles.page}>
        <ReportPdfHeader title="Invoice report" details={details} />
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
            invoiceTypeLabels[row.type],
            format.date(row.date),
            statusLabels[row.status],
            row.customerName,
            row.salesManagerName,
            row.branchName,
            row.paymentMethod ? paymentMethodLabels[row.paymentMethod] : "",
            format.money(row.grandTotal),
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
        {report.creditNotes && report.creditNotes.rows.length > 0 && (
          <View style={{ marginTop: 14 }}>
            <Text style={styles.totalValue}>Credit notes approved in the period</Text>
            {report.creditNotes.rows.map((row) => (
              <View key={row.id} style={styles.row} wrap={false}>
                <Text style={[styles.cell, { width: "17%" }]}>{row.creditNoteNumber}</Text>
                <Text style={[styles.cell, { width: "17%" }]}>{row.invoiceNumber}</Text>
                <Text style={[styles.cell, { width: "13%" }]}>{creditNoteTypeLabels[row.type]}</Text>
                <Text style={[styles.cell, { width: "10%" }]}>{format.date(row.date)}</Text>
                <Text style={[styles.cell, { width: "28%" }]}>{row.customerName}</Text>
                <Text style={[styles.cell, { width: "15%", textAlign: "right" }]}>{format.money(-row.grandTotal || 0)}</Text>
              </View>
            ))}
          </View>
        )}
      </Page>
    </Document>
  )
}
