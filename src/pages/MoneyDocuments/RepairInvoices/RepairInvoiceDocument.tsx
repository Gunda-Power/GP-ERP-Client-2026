import { StyleSheet, Text, View } from "@react-pdf/renderer"
import { InvoiceFrame, InvoiceLines, ReceivedItemsHeader, ServiceSum } from "@/pages/MoneyDocuments/Invoices/InvoiceDocument"
import type { RepairInvoice } from "./types"

// The printed repair invoice, an exact copy of the old system's service invoice (invoicePDFGenerator.js, invoiceType
// "Service"): the items brought in, what was wrong and done, then the service charge. The old one couldn't have spare
// parts: only when there are some, they print as the lines of a sale, with their sum above the service charge.
interface RepairInvoiceDocumentProps {
  invoice: RepairInvoice
  // "12/29/2026": the day it was finalized (a draft: made), in the company timezone.
  invoiceDate: string
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function RepairInvoiceDocument({ invoice, invoiceDate, countryName }: RepairInvoiceDocumentProps) {
  const { items, repair } = invoice

  const note = repair.repairReceivedNote

  const serviceCharge = invoice.serviceCharge ?? 0

  // The parts and the service charge take the VAT rate from the settings when it's saved, so they share one.
  const vatRate = invoice.serviceTaxRate ?? items[0]?.taxRate ?? 0

  const oldSerials = note.items.flatMap((item) => item.serialNumber ?? []).join(", ")

  const work: [string, string][] = [
    ["Error Description", repair.errorDescription || "N/A"],
    [repair.repairTypes.length > 1 ? "Types of Repair" : "Type of Repair", repair.repairTypes.join(", ") || "N/A"],
  ]

  // The units of its parts, as a sale's are listed.
  const serialPicks = repair.units.map(({ productId, serialNumber }, index) => ({
    productId,
    serialItem: { id: index, serialNumber, palletNumber: null, warehouseId: null, accessories: [] },
  }))

  return (
    <InvoiceFrame
      invoice={invoice}
      invoiceDate={invoiceDate}
      references={[
        "* Invoice Type: Service",
        oldSerials && `* Old S/N: ${oldSerials}`,
        note.oldInvoiceNumber && `* Old Invoice No.: ${note.oldInvoiceNumber}`,
      ]}
      countryName={countryName}
      serialPicks={serialPicks}
    >
      <ReceivedItemsHeader />
      {note.items.map((item, index) => (
        <View style={styles.tableRow} wrap={false} key={index}>
          <Text style={[styles.tableCell, { width: "12%", textAlign: "center" }]}>{index + 1}</Text>
          <Text style={[styles.tableCell, { width: "19%" }]}>{item.product?.sku ?? "N/A"}</Text>
          <Text style={[styles.tableCell, { width: "25%" }]}>{item.model}</Text>
          <Text style={[styles.tableCell, { width: "25%" }]}>{item.category ?? "N/A"}</Text>
          <Text style={[styles.tableCell, { width: "19%" }]}>{item.serialNumber ?? "N/A"}</Text>
        </View>
      ))}
      <View style={{ marginTop: 10 }}>
        <View style={{ marginBottom: 10, width: "100%" }}>
          {work.map(([label, value]) => (
            <View style={styles.tableRow} wrap={false} key={label}>
              <Text style={[styles.tableCell, { width: "30%", fontSize: 10 }]}>{label}</Text>
              <Text style={[styles.tableCell, { width: "70%", fontSize: 10 }]}>{value}</Text>
            </View>
          ))}
        </View>
        {items.length > 0 && (
          <View style={{ marginBottom: 10 }}>
            <InvoiceLines items={items} />
          </View>
        )}
        {items.length > 0 && <ServiceSum label="Spare Parts" value={invoice.subtotal - invoice.discountTotal - serviceCharge} />}
        <ServiceSum label="Service Charge" value={serviceCharge} />
        <ServiceSum label={`${vatRate}% VAT`} value={invoice.taxTotal} />
        <ServiceSum label="TOTAL" value={invoice.grandTotal} isBold />
      </View>
    </InvoiceFrame>
  )
}

// The tax invoice's table rows (../Invoices/InvoiceDocument.tsx).
const styles = StyleSheet.create({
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
})
