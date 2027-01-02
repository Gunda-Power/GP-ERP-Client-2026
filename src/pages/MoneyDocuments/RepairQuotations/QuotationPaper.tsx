import { StyleSheet, Text, View } from "@react-pdf/renderer"
import type { ReceivedItem } from "@/pages/MoneyDocuments/RepairInvoices/types"
import { QuotationFrame, QuotationLines, QuotationSum } from "@/pages/MoneyDocuments/Quotations/QuotationDocument"
import type { AfterSalesQuotationDetail, AfterSalesQuotationSummary } from "./types"

// The printed quotation of a repair or a warranty claim, the old system's (pdfGenerator.js): the sales quotation around
// its own tables. A repair's ("Service") lists the items brought in, then the service charge; a warranty claim's lists
// the replacement products as a sale does. What the old ones couldn't have is added only when there is some: a repair's
// spare parts, as product lines, with their sum above the service charge; and a claim's fee, as the last line. The
// amounts are the server's. Used by RepairQuotationDocument and WarrantyQuotationDocument.
// 1234.5 → "1,234.50"
const formatNumber = (value: number) => value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")

interface QuotationPaperProps {
  quotation: Omit<AfterSalesQuotationSummary, "customer"> & AfterSalesQuotationDetail
  // A repair's: the items brought in.
  receivedItems?: ReceivedItem[]
  // The customer's country, by name (the PDF renders outside the app's data hooks).
  countryName: string
}

export function QuotationPaper({ quotation, receivedItems, countryName }: QuotationPaperProps) {
  const { items } = quotation

  const serviceCharge = quotation.serviceCharge ?? 0

  const vatRate = quotation.serviceTaxRate ?? items[0]?.taxRate ?? 0

  const beforeVat = quotation.subtotal - quotation.discountTotal

  const serviceSum = (label: string, value: number) => (
    <View style={styles.tableRow} wrap={false}>
      <Text style={[styles.tableCell, styles.serviceLabel]}>{label}</Text>
      <Text style={[styles.tableCell, styles.serviceValue]}>Rs. {formatNumber(value)}</Text>
    </View>
  )

  return (
    <QuotationFrame
      quotation={quotation}
      salesPerson={quotation.creator?.name}
      invoiceType={receivedItems ? "Service" : "Warranty"}
      countryName={countryName}
    >
      {receivedItems ? (
        <>
          <View style={styles.table}>
            <View style={styles.tableHeader}>
              <Text style={[styles.headerCell, styles.numberCol]}>#</Text>
              <Text style={[styles.headerCell, styles.itemCol]}>SKU</Text>
              <Text style={[styles.headerCell, styles.itemCol]}>Model</Text>
              <Text style={[styles.headerCell, styles.itemCol]}>Category</Text>
              <Text style={[styles.headerCell, styles.itemCol]}>Serial Number</Text>
            </View>
            {receivedItems.map((item, index) => (
              <View style={styles.tableRow} wrap={false} key={index}>
                <Text style={[styles.tableCell, styles.numberCol]}>{index + 1}</Text>
                <Text style={[styles.tableCell, styles.itemCol]}>{item.product?.sku ?? "N/A"}</Text>
                <Text style={[styles.tableCell, styles.itemCol]}>{item.model}</Text>
                <Text style={[styles.tableCell, styles.itemCol]}>{item.category ?? "N/A"}</Text>
                <Text style={[styles.tableCell, styles.itemCol]}>{item.serialNumber ?? "N/A"}</Text>
              </View>
            ))}
          </View>
          {items.length > 0 && <QuotationLines items={items} />}
          <View style={{ width: "90%", marginTop: 10 }}>
            {items.length > 0 && serviceSum("Spare Parts", beforeVat - serviceCharge)}
            {serviceSum("Service Charge", serviceCharge)}
            {serviceSum(`${vatRate}% VAT`, quotation.taxTotal)}
            {serviceSum("Total", quotation.grandTotal)}
          </View>
        </>
      ) : (
        <QuotationLines items={items} charge={quotation.serviceCharge === null ? undefined : { label: "Warranty Fee", amount: serviceCharge }}>
          <QuotationSum isFirst label="Subtotal" value={beforeVat} />
          <QuotationSum label={`${vatRate}% VAT`} value={quotation.taxTotal} />
          <QuotationSum label="Total" value={quotation.grandTotal} />
        </QuotationLines>
      )}
    </QuotationFrame>
  )
}

// The old pdfGenerator.js styles of a service quotation's tables, without its fontWeight (see QuotationDocument.tsx).
const styles = StyleSheet.create({
  table: {
    marginTop: 15,
    width: "90%",
  },
  numberCol: {
    width: "4%",
  },
  itemCol: {
    width: "16%",
    textAlign: "center",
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
  serviceLabel: {
    width: "75%",
    textAlign: "right",
    textTransform: "uppercase",
    fontSize: 11,
  },
  serviceValue: {
    width: "22%",
    textAlign: "right",
    fontSize: 11,
    borderLeftWidth: 0,
  },
})
