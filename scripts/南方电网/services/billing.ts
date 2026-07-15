import type { CSGAccount } from "../types"

export type BillLookupContext = {
  account: CSGAccount
  authToken: string
  customerNumber: string
  yearMonths: string[]
}

type OfficialBillRequest = (
  path: string,
  payload: Record<string, unknown>,
  options: {
    authToken: string
    customerNumber: string
    timeout: number
  },
) => Promise<unknown>

export function summarizeBillResponseShape(value: unknown) {
  const items = extractBillItems(value)

  return {
    container: Array.isArray(value) ? "array" : value == null ? "null" : typeof value,
    itemCount: items.length,
    itemKeys: isRecord(items[0]) ? Object.keys(items[0]).sort() : [],
  }
}

export async function probeOfficialBillList(
  request: OfficialBillRequest,
  context: BillLookupContext,
) {
  const requestOptions = {
    authToken: context.authToken,
    customerNumber: context.customerNumber,
    timeout: 8,
  }
  const sortedMonths = [...context.yearMonths].sort()

  try {
    const path = "charge/queryEleBills"
    const data = await request(path, {
      eleCustId: context.account.eleCustomerId,
      startTime: sortedMonths[0] ?? "",
      endTime: sortedMonths.at(-1) ?? "",
      queryType: "2",
      pageNum: 1,
      pageSize: 24,
    }, requestOptions)
    const summary = summarizeBillResponseShape(data)
    console.log("[CSG] billFallback:shape", path, JSON.stringify(summary))
    if (Object.keys(selectOfficialBillAmounts(data, context.yearMonths)).length > 0) {
      return data
    }
  } catch {
    console.log("[CSG] billFallback:failed", "charge/queryEleBills", "request-failed")
  }

  const years = [...new Set(context.yearMonths.map((month) => month.slice(0, 4)).filter(Boolean))]
  const annualResponses: unknown[] = []
  for (const electricityBillYear of years) {
    try {
      const path = "charge/selectElecBill"
      const data = await request(path, {
        eleCustId: context.account.eleCustomerId,
        electricityBillYear,
        areaCode: context.account.areaCode,
      }, requestOptions)
      console.log("[CSG] billFallback:shape", path, JSON.stringify(summarizeBillResponseShape(data)))
      annualResponses.push(data)
    } catch {
      console.log("[CSG] billFallback:failed", "charge/selectElecBill", "request-failed")
    }
  }

  if (annualResponses.length === 0) return null
  return annualResponses.length === 1 ? annualResponses[0] : annualResponses
}

export function selectOfficialBillAmounts(raw: unknown, yearMonths: readonly string[]) {
  const requestedMonths = new Set(yearMonths)
  const result: Partial<Record<string, number>> = {}

  for (const item of extractBillItems(raw)) {
    if (!isRecord(item)) continue
    const month = normalizeYearMonth(
      item.electricityBillYearMonth
      ?? item.startMonthDate
      ?? item.billMonth
      ?? item.month,
    )
    if (!month || !requestedMonths.has(month)) continue

    const amount = toNonNegativeNumber(
      item.totalElectricity
      ?? item.totalEleCharge
      ?? item.amount
      ?? item.charge,
    )
    if (amount != null) {
      result[month] = amount
    }
  }

  return result
}

function extractBillItems(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (isRecord(item) && hasBillContainer(item)) {
        return extractBillItems(item)
      }
      return [item]
    })
  }
  if (!isRecord(value)) return []

  for (const key of ["billList", "billUserAndYear", "result", "list"] as const) {
    if (Array.isArray(value[key])) {
      return value[key]
    }
  }
  return []
}

function hasBillContainer(value: Record<string, any>) {
  return ["billList", "billUserAndYear", "result", "list"].some((key) => Array.isArray(value[key]))
}

function normalizeYearMonth(value: unknown) {
  const match = String(value ?? "").match(/(20\d{2})\D*(0?[1-9]|1[0-2])/) 
  return match ? `${match[1]}${match[2].padStart(2, "0")}` : null
}

function toNonNegativeNumber(value: unknown) {
  if (value == null || value === "") return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value != null && !Array.isArray(value)
}
