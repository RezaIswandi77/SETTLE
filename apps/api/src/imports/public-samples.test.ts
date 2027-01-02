import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import test from "node:test";
import { parseCsv } from "./csv-parser.js";

/**
 * This is a small, checked-in excerpt of the public CC0 sample preview listed
 * in docs/TEST_DATASETS.md. It is intentionally a parser fixture, not a POS or
 * Xendit adapter contract and not the complete 1,000-row downloadable file.
 */
test("public financial CSV preview parses as a stable UTF-8 comma-delimited file", async () => {
  const bytes = await readFile(fileURLToPath(new URL("../../test/fixtures/public-financial-transactions-preview.csv", import.meta.url)));
  const result = await parseCsv(Readable.from([bytes]), { delimiter: ",", header: "present" });

  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.deepEqual(result.headers, [
    "transaction_id", "posted_at", "account_iban", "merchant", "category",
    "amount", "currency", "status", "reference",
  ]);
  assert.equal(result.records.length, 5);
  assert.equal(result.records[0]?.values[5], "5769.35");
  assert.equal(result.records[0]?.values[6], "NOK");
  assert.equal(result.records[0]?.values[7], "reversed");
  assert.equal(result.records[2]?.values[3], "Pinnacle Dynamics");
  assert.equal(result.records[3]?.values[4], "Refund");
});
