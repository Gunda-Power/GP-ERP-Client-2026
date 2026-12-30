// `npm run check:amounts`: proves the client's preview of a document's amounts gives the server's figures to the cent.
// It runs the worked examples shared with the server (src/pages/MoneyDocuments/documentAmounts.cases.json) through
// src/pages/MoneyDocuments/documentAmounts.ts, and, when the server repo sits beside this one, fails if either file differs from the
// server's copy. Rules: GP-ERP-Server/docs/decisions/document-amounts.md.
import { existsSync, readFileSync } from "node:fs"
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  AmountError,
  documentAmounts,
  formatHundredths,
  lineVatRate,
  parseHundredths,
  type DiscountType,
  type DocumentAmounts,
  type LineInput,
  type VatMethod,
} from "../src/pages/MoneyDocuments/documentAmounts.ts"
import { creditForAmount, creditForQuantity, leftToCredit, type CreditFigures } from "../src/pages/MoneyDocuments/creditAmounts.ts"

interface CaseLine {
  quantity: number
  unitPrice: string
  discountType: DiscountType
  discountValue: string
  vatRate: string
}

interface Cases {
  vatRates: { name: string; method: VatMethod; companyRate: string; productRate: string | null; expected: string }[]
  cases: { name: string; lines: CaseLine[]; expected: Record<string, unknown> }[]
  errors: { name: string; lines: CaseLine[]; expected: { lineNo: number; problem: string } }[]
}

const read = (path: URL) => readFileSync(path, "utf8").replace(/\r\n/g, "\n")
const clientFile = (name: string) => new URL(`../src/pages/MoneyDocuments/${name}`, import.meta.url)
const serverFile = (name: string) => new URL(`../../GP-ERP-Server/src/platform/money/${name}`, import.meta.url)

const examples = JSON.parse(read(clientFile("documentAmounts.cases.json"))) as Cases

const hundredths = (text: string) => {
  const value = parseHundredths(text)
  if (value === null) throw new Error(`Bad example value: ${text}`)
  return value
}

const toInput = (line: CaseLine): LineInput => ({
  quantity: hundredths(String(line.quantity)),
  unitPrice: hundredths(line.unitPrice),
  discountType: line.discountType,
  discountValue: hundredths(line.discountValue),
  vatRate: hundredths(line.vatRate),
})

const asText = (amounts: DocumentAmounts) => ({
  lines: amounts.lines.map((line) => ({
    subtotal: formatHundredths(line.subtotal),
    discount: formatHundredths(line.discount),
    taxable: formatHundredths(line.taxable),
    vat: formatHundredths(line.vat),
    total: formatHundredths(line.total),
  })),
  subtotal: formatHundredths(amounts.subtotal),
  discount: formatHundredths(amounts.discount),
  taxable: formatHundredths(amounts.taxable),
  vat: formatHundredths(amounts.vat),
  grandTotal: formatHundredths(amounts.grandTotal),
})

describe("worked examples", () => {
  for (const { name, method, companyRate, productRate, expected } of examples.vatRates) {
    it(`VAT rate, ${name}`, () => {
      const rate = lineVatRate(method, hundredths(companyRate), productRate === null ? null : hundredths(productRate))
      assert.equal(formatHundredths(rate), expected)
    })
  }
  for (const { name, lines, expected } of examples.cases) {
    it(name, () => assert.deepEqual(asText(documentAmounts(lines.map(toInput))), expected))
  }
  for (const { name, lines, expected } of examples.errors) {
    it(`refuses: ${name}`, () =>
      assert.throws(
        () => documentAmounts(lines.map(toInput)),
        (error) => error instanceof AmountError && error.lineNo === expected.lineNo && error.problem === expected.problem,
      ))
  }
})

describe("credit notes", () => {
  // 3 units at 100.01, 10.00 off, 18% VAT.
  const charged: CreditFigures = { quantity: 3n, subtotal: 30003n, discount: 1000n, vat: 5221n, total: 34224n }
  const nothing: CreditFigures = { quantity: 0n, subtotal: 0n, discount: 0n, vat: 0n, total: 0n }
  const add = (a: CreditFigures, b: CreditFigures): CreditFigures => ({
    quantity: a.quantity + b.quantity,
    subtotal: a.subtotal + b.subtotal,
    discount: a.discount + b.discount,
    vat: a.vat + b.vat,
    total: a.total + b.total,
  })

  it("units returned one by one give back exactly what was charged", () => {
    let credited = nothing
    for (let unit = 0; unit < 3; unit += 1) credited = add(credited, creditForQuantity(leftToCredit(charged, credited), 1n))
    assert.deepEqual(credited, charged)
  })
  it("an amount, then the rest, gives back exactly what was charged", () => {
    const first = creditForAmount(charged, 10000n)
    assert.equal(first.total, 10000n)
    const rest = leftToCredit(charged, first)
    assert.deepEqual({ ...add(first, creditForAmount(rest, rest.total)), quantity: 3n }, charged)
  })
})

describe("same as the server's copy", () => {
  for (const name of ["documentAmounts.ts", "documentAmounts.cases.json", "creditAmounts.ts"]) {
    it(name, (context) => {
      if (!existsSync(serverFile(name))) return context.skip("GP-ERP-Server isn't beside this repo")
      assert.equal(read(clientFile(name)), read(serverFile(name)), `src/pages/MoneyDocuments/${name} differs from the server's copy`)
    })
  }
})
