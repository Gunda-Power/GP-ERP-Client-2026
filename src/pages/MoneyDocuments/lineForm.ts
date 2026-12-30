import { z } from "zod"
import type { ProductRow } from "@/pages/Products/types"

// A product line as a form edits it: the quotation and invoice forms (with LinesEditor.tsx), and the line checks the
// other documents' forms reuse.
// The look of every value the user fills in or changes on a document form, so those places stand out.
export const fillable = "border-primary/30 bg-primary/5 dark:bg-primary/10"
export const optionalAmount = z.string().regex(/^(\d+(\.\d{1,2})?)?$/, "Enter an amount, e.g. 1250.50")

// A quantity above 0. Only a product sold in fractions may have decimals: checkQuantity.
export const quantityText = z.string().regex(/^(?=.*[1-9])\d{1,6}(\.\d{1,2})?$/, "More than 0, at most 2 decimals")

/** Refuses part of a unit of a product sold in whole units, as the server does (assertQuantityFits). */

export function checkQuantity(line: { quantity: string; soldInFractions: boolean }, ctx: z.RefinementCtx) {
  if (!line.soldInFractions && !Number.isInteger(Number(line.quantity))) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Sold in whole units" })
}

/** Adds quantities without JavaScript's decimal errors: 0.1 + 0.2 is 0.3. */

export const sumQuantities = (quantities: number[]) => quantities.reduce((sum, quantity) => sum + Math.round(quantity * 100), 0) / 100

// Half-up to 2 decimals, like the server's calculation version 1.
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

export interface LineValues {
  price: number
  quantity: string
  specialPrice: string
  discount: string
  discountType: "percentage" | "fixed"
}

// Calculation version 1 (GP-ERP-Server quotations.amounts.ts): each line's VAT rounded on its own. Only the purchase
// order, repair invoice and warranty invoice forms still use it, until each moves to version 2 (preview.ts).
export function lineAmounts(line: LineValues, vatRate: number) {
  const unitPrice = line.specialPrice === "" ? line.price : Number(line.specialPrice)
  // In whole cents × hundredths of a unit: 1.5 × 99.99 is 149.985 exactly, which JavaScript's decimals miss.
  const subtotal = Math.round((Math.round(unitPrice * 100) * Math.round((Number(line.quantity) || 0) * 100)) / 100) / 100
  const value = Number(line.discount) || 0
  const discount = round(line.discountType === "percentage" ? (subtotal * value) / 100 : value)
  const tax = round(((subtotal - discount) * vatRate) / 100)
  return { subtotal, discount, tax, total: subtotal - discount + tax }
}

// Number fields are typed as text and converted on submit. sku is shown, not sent. price is the product's price for a
// new line and the saved price for an existing one; specialPrice replaces it when filled in.
export const lineSchema = z
  .object({
    productId: z.string(),
    sku: z.string(),
    description: z.string(),
    price: z.number(),
    quantity: quantityText,
    // Product.soldInFractions; true when the product isn't in the list, so the server decides.
    soldInFractions: z.boolean(),
    specialPrice: optionalAmount,
    discount: optionalAmount,
    discountType: z.enum(["percentage", "fixed"]),
  })
  .superRefine((line, ctx) => {
    checkQuantity(line, ctx)
    if (line.discountType === "percentage" && Number(line.discount) > 100) {
      ctx.addIssue({ code: "custom", path: ["discount"], message: "Up to 100%" })
    } else if (line.discountType === "fixed") {
      const { subtotal, discount } = lineAmounts(line, 0)
      if (discount > subtotal) ctx.addIssue({ code: "custom", path: ["discount"], message: "More than the line" })
    }
  })

export type FormLine = z.infer<typeof lineSchema>

/** A new line for a product picked in ProductPickerDialog: one unit at the product's price. */

export function newLine(product: ProductRow): FormLine {
  return {
    productId: product.id,
    sku: product.sku,
    description: product.title,
    price: product.price,
    quantity: "1",
    soldInFractions: product.soldInFractions,
    specialPrice: "",
    discount: "",
    discountType: "percentage",
  }
}

/** A form line as the server takes it. A blank or zero discount is no discount. */

export function toItemInput(line: FormLine) {
  const discountValue = Number(line.discount) || 0
  return {
    productId: line.productId,
    description: line.description,
    quantity: Number(line.quantity),
    unitPrice: line.specialPrice === "" ? line.price : Number(line.specialPrice),
    discountType: discountValue === 0 ? ("none" as const) : line.discountType,
    discountValue,
  }
}

// A typed amount shown with thousands commas, keeping what is typed after the point ("1250." stays "1,250.").
export function withCommas(value: string) {
  const [whole, decimals] = value.split(".")
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return decimals === undefined ? grouped : `${grouped}.${decimals}`
}

// The box's text back to the plain amount the form keeps: digits and one point, at most 2 decimals, no leading zeros.
export function plainAmount(text: string) {
  const [whole, ...rest] = text.replace(/[^\d.]/g, "").split(".")
  const digits = whole.replace(/^0+(?=\d)/, "")
  return rest.length === 0 ? digits : `${digits || "0"}.${rest.join("").slice(0, 2)}`
}
