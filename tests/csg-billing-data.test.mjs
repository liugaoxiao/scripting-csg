import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const billingModuleUrl = new URL("../scripts/南方电网/services/billing.ts", import.meta.url)
const powerSource = readFileSync(new URL("../scripts/南方电网/services/power.ts", import.meta.url), "utf8")

test("summarizes official bill response shape without logging values", async () => {
  const { summarizeBillResponseShape } = await import(billingModuleUrl)

  assert.deepEqual(summarizeBillResponseShape([
    { billMonth: "202606", totalCharge: "56.78", accountNumber: "secret" },
  ]), {
    container: "array",
    itemCount: 1,
    itemKeys: ["accountNumber", "billMonth", "totalCharge"],
  })
  assert.deepEqual(summarizeBillResponseShape({ result: [{ month: "202607", amount: 12.34 }] }), {
    container: "object",
    itemCount: 1,
    itemKeys: ["amount", "month"],
  })
  assert.deepEqual(summarizeBillResponseShape({
    billList: [{ electricityBillYearMonth: "202606", totalElectricity: "56.78" }],
  }), {
    container: "object",
    itemCount: 1,
    itemKeys: ["electricityBillYearMonth", "totalElectricity"],
  })
  assert.deepEqual(summarizeBillResponseShape(null), {
    container: "null",
    itemCount: 0,
    itemKeys: [],
  })
})

test("falls back to the second official bill endpoint", async () => {
  const { probeOfficialBillList } = await import(billingModuleUrl)
  const calls = []
  const expected = { billUserAndYear: [{ electricityBillYearMonth: "202606", totalElectricity: "56.78" }] }
  const request = async (path, payload) => {
    calls.push({ path, payload })
    if (path === "charge/queryEleBills") {
      throw new Error("primary unavailable")
    }
    return expected
  }

  const result = await probeOfficialBillList(request, {
    account: {
      accountNumber: "DEMO_ACCOUNT",
      areaCode: "031800",
      eleCustomerId: "customer-id",
      meteringPointId: "point-id",
      meteringPointNumber: "point-number",
      address: "",
      userName: "",
    },
    authToken: "token",
    customerNumber: "customer-number",
    yearMonths: ["202607", "202606"],
  })

  assert.equal(result, expected)
  assert.deepEqual(calls.map((item) => item.path), [
    "charge/queryEleBills",
    "charge/selectElecBill",
  ])
  assert.deepEqual(calls[0].payload, {
    eleCustId: "customer-id",
    startTime: "202606",
    endTime: "202607",
    queryType: "2",
    pageNum: 1,
    pageSize: 24,
  })
  assert.deepEqual(calls[1].payload, {
    eleCustId: "customer-id",
    electricityBillYear: "2026",
    areaCode: "031800",
  })
})

test("falls back when the first endpoint has no requested billing month", async () => {
  const { probeOfficialBillList } = await import(billingModuleUrl)
  const calls = []
  const expected = { billUserAndYear: [{ electricityBillYearMonth: "202606", totalElectricity: "56.78" }] }
  const request = async (path) => {
    calls.push(path)
    return path === "charge/queryEleBills"
      ? { billList: [{ electricityBillYearMonth: "202501", totalElectricity: "12.00" }] }
      : expected
  }

  const result = await probeOfficialBillList(request, {
    account: {
      accountNumber: "account",
      areaCode: "031800",
      eleCustomerId: "customer-id",
      meteringPointId: "point-id",
      meteringPointNumber: "point-number",
      address: "",
      userName: "",
    },
    authToken: "token",
    customerNumber: "customer-number",
    yearMonths: ["202607", "202606"],
  })

  assert.equal(result, expected)
  assert.deepEqual(calls, ["charge/queryEleBills", "charge/selectElecBill"])
})

test("selects official bill amounts by billing month", async () => {
  const { selectOfficialBillAmounts } = await import(billingModuleUrl)
  const result = selectOfficialBillAmounts({
    billList: [
      { electricityBillYearMonth: "202607", totalElectricity: "12.34" },
      { startMonthDate: "2026-06", totalElectricity: 56.78 },
      { electricityBillYearMonth: "202605", totalElectricity: "not-a-number" },
    ],
  }, ["202607", "202606"])

  assert.deepEqual(result, {
    "202607": 12.34,
    "202606": 56.78,
  })
})

test("probes official bills only when primary charge totals are missing", () => {
  assert.ok(powerSource.includes('import { probeOfficialBillList, selectOfficialBillAmounts } from "./billing"'))
  assert.ok(powerSource.includes("primaryMonthTotalCharge == null || primaryPreviousMonthCharge == null"))
  assert.ok(powerSource.includes("await probeOfficialBillList(requestJSON"))
  assert.ok(powerSource.includes("yearMonths: [yearMonth, previousYearMonth]"))
  assert.ok(powerSource.includes("selectOfficialBillAmounts(officialBillData, [yearMonth, previousYearMonth])"))
  assert.ok(powerSource.includes("primaryMonthTotalCharge ?? officialBillAmounts[yearMonth] ?? cached?.monthTotalCharge ?? null"))
  assert.ok(powerSource.includes("primaryPreviousMonthCharge ?? officialBillAmounts[previousYearMonth] ?? cached?.previousMonthCharge ?? null"))
})
