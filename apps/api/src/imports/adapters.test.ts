import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import test from "node:test";
import { parseCsv, type CsvDelimiter } from "./csv-parser.js";
import { mapPosRows } from "./pos-mapping.js";
import { adaptXenditTransactionsReport } from "./xendit-transactions-report.js";
import { normalizeDecimalText } from "./money-text.js";

async function parseFixture(path: string, delimiter: CsvDelimiter = ",") {
  const bytes = await readFile(fileURLToPath(new URL(path, import.meta.url)));
  const parsed = await parseCsv(Readable.from([bytes]), { delimiter, header: "present" });
  assert.equal(parsed.status, "success");
  if (parsed.status !== "success") throw new Error("Synthetic fixture failed to parse");
  return parsed;
}

test("current Xendit report maps payment and settlement lifecycle independently", async () => {
  const parsed = await parseFixture("../../test/fixtures/xendit-transactions-report-current.synthetic.csv");
  const result = adaptXenditTransactionsReport(parsed.headers, parsed.records);
  assert.equal(result.status, "success");
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0]?.transaction?.transactionStatus, "SUCCESSFUL");
  assert.equal(result.rows[0]?.transaction?.settlementStatus, "SETTLED");
  assert.equal(result.rows[1]?.transaction?.transactionStatus, "SUCCESSFUL");
  assert.equal(result.rows[1]?.transaction?.settlementStatus, "PENDING");
  assert.equal(result.rows[0]?.transaction?.amount.amount, "100000");
  assert.equal(result.rows[0]?.transaction?.fee.amount, "2000");
  assert.equal(result.rows[0]?.transaction?.fee.currency, null);
  assert.equal(result.rows[0]?.transaction?.withholdingTax.currency, "IDR");
  assert.equal(result.rows[0]?.transaction?.netAmount.amount, "97780");
  assert.equal(result.rows[0]?.transaction?.providerTransactionId, "xnd_synthetic_txn_001");
});

test("current Xendit adapter refuses legacy or incomplete report layouts", () => {
  const result = adaptXenditTransactionsReport(["Status", "Type", "Currency", "Amount"], []);
  assert.equal(result.status, "invalid_structure");
  assert.ok(result.diagnostics.some((item) => item.code === "XENDIT_CURRENT_REPORT_COLUMN_MISSING"));
});

test("unknown Xendit status and type are retained for review, not silently mapped", async () => {
  const parsed = await parseFixture("../../test/fixtures/xendit-transactions-report-current.synthetic.csv");
  const headers = parsed.headers ?? [];
  const values = [...(parsed.records[0]?.values ?? [])];
  values[headers.indexOf("Status")] = "FUTURE_STATUS";
  values[headers.indexOf("Type")] = "FUTURE_TYPE";
  const result = adaptXenditTransactionsReport(headers, [{ ...parsed.records[0]!, values }]);
  assert.equal(result.rows[0]?.outcome, "needs_review");
  assert.equal(result.rows[0]?.transaction?.transactionStatus, "FUTURE_STATUS");
  assert.equal(result.rows[0]?.transaction?.transactionKind, "FUTURE_TYPE");
});

test("POS mapping accepts explicit headers, value maps and decimal convention", async () => {
  const parsed = await parseFixture("../../test/fixtures/pos-payment-sample.synthetic.csv");
  const result = mapPosRows(parsed.headers, parsed.records, {
    mappingVersion: "1",
    columns: {
      sourceRecordId: "payment_id", reference: "order_ref", amount: "paid_amount",
      currency: "currency", transactionKind: "payment_type", transactionStatus: "payment_status",
      paymentAt: "paid_at",
    },
    valueMaps: {
      transactionKind: { "Card Payment": "PAYMENT", "Refund": "REFUND" },
      transactionStatus: { "Paid": "SUCCESSFUL", "Pending": "PENDING" },
    },
    decimal: { decimalSeparator: ",", groupSeparator: "." },
    sourceTimezone: "Asia/Jakarta",
  });
  assert.equal(result.status, "success");
  assert.equal(result.rows[0]?.outcome, "accepted");
  assert.equal(result.rows[0]?.transaction?.amount.amount, "1234.560");
  assert.equal(result.rows[0]?.transaction?.amount.rawAmount, "1.234,560");
  assert.equal(result.rows[0]?.transaction?.sourceRecordId, "000123");
  assert.equal(result.rows[0]?.transaction?.transactionKind, "PAYMENT");
  assert.equal(result.rows[0]?.transaction?.paymentAt, "2026-12-30 17:01:15");
});

test("POS mapping rejects missing or unknown explicit mappings", async () => {
  const parsed = await parseFixture("../../test/fixtures/pos-payment-sample.synthetic.csv");
  const missingColumn = mapPosRows(parsed.headers, parsed.records, {
    mappingVersion: "1",
    columns: { amount: "missing_amount", currency: "currency", transactionKind: "payment_type" },
    valueMaps: { transactionKind: { "Card Payment": "PAYMENT" } },
    decimal: { decimalSeparator: "," },
  });
  assert.equal(missingColumn.status, "invalid_configuration");

  const unknownKind = mapPosRows(parsed.headers, parsed.records, {
    mappingVersion: "1",
    columns: { amount: "paid_amount", currency: "currency", transactionKind: "payment_type" },
    valueMaps: { transactionKind: {} },
    decimal: { decimalSeparator: ",", groupSeparator: "." },
  });
  assert.equal(unknownKind.rows[0]?.outcome, "rejected");
  assert.equal(unknownKind.rows[0]?.diagnostics[0]?.code, "POS_KIND_UNMAPPED");
});

test("decimal normalization is explicit and exact text, never floating point", () => {
  assert.equal(normalizeDecimalText("001.234,560", { decimalSeparator: ",", groupSeparator: "." }), "1234.560");
  assert.equal(normalizeDecimalText("1234.56", { decimalSeparator: "." }), "1234.56");
  assert.equal(normalizeDecimalText("1.23.4,56", { decimalSeparator: ",", groupSeparator: "." }), null);
  assert.equal(normalizeDecimalText("1,234.56", { decimalSeparator: "." }), null);
});
