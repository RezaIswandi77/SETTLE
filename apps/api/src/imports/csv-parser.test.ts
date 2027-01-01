import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { detectCsvDialect, parseCsv } from "./csv-parser.js";

const parse = (text: string, options: Parameters<typeof parseCsv>[1] = { delimiter: ",", header: "present" }) =>
  parseCsv(Readable.from([Buffer.from(text, "utf8")]), options);

test("parses quoted commas, escaped quotes and embedded newlines without shifting fields", async () => {
  const result = await parse('id,description\n001,"hello, ""world""\nnext line"\n');
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.deepEqual(result.headers, ["id", "description"]);
  assert.deepEqual(result.records[0]?.values, ["001", 'hello, "world"\nnext line']);
  assert.equal(result.records[0]?.rowNumber, 2);
  assert.equal(result.records[0]?.physicalLineEnd, 3);
});

test("preserves exact financial-like strings and leading zeroes", async () => {
  const result = await parse('amount\n100000\n0012500\n"1.234,56"\n1234.56\n-500.00\n');
  assert.equal(result.status, "success", JSON.stringify(result));
  if (result.status !== "success") return;
  assert.deepEqual(result.records.map((row) => row.values[0]), [
    "100000", "0012500", "1.234,56", "1234.56", "-500.00",
  ]);
});

test("preserves empty strings and Unicode", async () => {
  const result = await parse('name,note\nReza,\n東京,こんにちは\n');
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.deepEqual(result.records.map((row) => row.values), [["Reza", ""], ["東京", "こんにちは"]]);
});

test("parses semicolon-delimited input when configured", async () => {
  const result = await parse('kode;nominal\n001;1.234,56\n', { delimiter: ";", header: "present" });
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.deepEqual(result.headers, ["kode", "nominal"]);
  assert.deepEqual(result.records[0]?.values, ["001", "1.234,56"]);
});

test("detects a unique delimiter but never infers header presence", () => {
  const detection = detectCsvDialect("id;name\r\n1;alpha\r\n2;beta\r\n");
  assert.equal(detection.status, "detected");
  assert.equal(detection.delimiter, ";");
  assert.equal(detection.lineEnding, "CRLF");
  assert.equal(detection.quoteCharacter, '"' );
  assert.equal(detection.headerPresence, "requires_explicit_configuration");
});

test("returns ambiguous when delimiter evidence is insufficient", () => {
  const detection = detectCsvDialect("single value\nsecond value\n");
  assert.equal(detection.status, "ambiguous");
  assert.equal(detection.delimiter, null);
});

test("requires explicit delimiter and header mode", async () => {
  const missingDelimiter = await parse("a,b\n1,2\n", { header: "present" });
  assert.equal(missingDelimiter.status, "ambiguous_configuration");
  const missingHeader = await parse("a,b\n1,2\n", { delimiter: "," });
  assert.equal(missingHeader.status, "ambiguous_configuration");
});

test("rejects duplicate and empty headers", async () => {
  const duplicate = await parse("id,id\n1,2\n");
  assert.equal(duplicate.status, "invalid_input");
  if (duplicate.status === "invalid_input") assert.equal(duplicate.error.code, "DUPLICATE_HEADER");

  const empty = await parse("id,\n1,2\n");
  assert.equal(empty.status, "invalid_input");
  if (empty.status === "invalid_input") assert.equal(empty.error.code, "EMPTY_HEADER");
});

test("rejects inconsistent column counts", async () => {
  const result = await parse("a,b\n1,2\n3\n");
  assert.equal(result.status, "invalid_input");
  if (result.status === "invalid_input") assert.equal(result.error.code, "INCONSISTENT_COLUMN_COUNT");
});

test("rejects malformed quoted records", async () => {
  const result = await parse('a,b\n1,"unterminated\n');
  assert.equal(result.status, "parsing_failure");
});

test("rejects empty file and accepts header-only file", async () => {
  const empty = await parse("");
  assert.equal(empty.status, "invalid_input");
  if (empty.status === "invalid_input") assert.equal(empty.error.code, "EMPTY_FILE");

  const headerOnly = await parse("a,b\n");
  assert.equal(headerOnly.status, "success");
  if (headerOnly.status === "success") assert.equal(headerOnly.records.length, 0);
});

test("enforces file byte limit", async () => {
  const result = await parse("a\n123456\n", {
    delimiter: ",", header: "present", limits: { maxFileBytes: 4 },
  });
  assert.equal(result.status, "resource_limit_exceeded");
  if (result.status === "resource_limit_exceeded") assert.equal(result.error.code, "FILE_TOO_LARGE");
});

test("enforces field, header and record limits", async () => {
  const field = await parse("a\n12345\n", {
    delimiter: ",", header: "present", limits: { maxFieldLength: 4 },
  });
  assert.equal(field.status, "resource_limit_exceeded");
  if (field.status === "resource_limit_exceeded") assert.equal(field.error.code, "FIELD_TOO_LONG");

  const header = await parse("longheader\nx\n", {
    delimiter: ",", header: "present", limits: { maxHeaderLength: 4 },
  });
  assert.equal(header.status, "resource_limit_exceeded");
  if (header.status === "resource_limit_exceeded") assert.equal(header.error.code, "HEADER_TOO_LONG");

  const record = await parse("a\n123456789\n", {
    delimiter: ",", header: "present", limits: { maxRecordSize: 4 },
  });
  assert.equal(record.status, "resource_limit_exceeded");
});

test("enforces column and row limits", async () => {
  const columns = await parse("a,b,c\n1,2,3\n", {
    delimiter: ",", header: "present", limits: { maxColumns: 2 },
  });
  assert.equal(columns.status, "resource_limit_exceeded");
  if (columns.status === "resource_limit_exceeded") assert.equal(columns.error.code, "TOO_MANY_COLUMNS");

  const rows = await parse("a\n1\n2\n", {
    delimiter: ",", header: "present", limits: { maxRows: 1 },
  });
  assert.equal(rows.status, "resource_limit_exceeded");
  if (rows.status === "resource_limit_exceeded") assert.equal(rows.error.code, "TOO_MANY_ROWS");
});

test("preserves a UTF-8 BOM policy and rejects invalid UTF-8", async () => {
  const withBom = await parse("\uFEFFid,name\n1,alpha\n");
  assert.equal(withBom.status, "success");
  if (withBom.status === "success") assert.deepEqual(withBom.headers, ["id", "name"]);

  const invalidBytes = Readable.from([Buffer.from([0x61, 0x2c, 0x62, 0x0a, 0xff, 0x0a])]);
  const invalid = await parseCsv(invalidBytes, { delimiter: ",", header: "present" });
  assert.equal(invalid.status, "invalid_input");
  if (invalid.status === "invalid_input") {
    assert.equal(invalid.error.code, "INVALID_UTF8");
    assert.equal(invalid.detection.encoding, "unknown");
  }
});

test("parses the existing synthetic Xendit fixture without asserting provider byte compatibility", async () => {
  const { readFile } = await import("node:fs/promises");
  const { fileURLToPath } = await import("node:url");
  const path = fileURLToPath(new URL("../../test/fixtures/xendit-transactions-report-current.synthetic.csv", import.meta.url));
  const content = await readFile(path);
  const result = await parseCsv(Readable.from([content]), { delimiter: ",", header: "present" });
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.equal(result.records.length, 2);
  assert.equal(result.headers?.includes("Transaction ID"), true);
});


test("preserves empty physical records as invalid structure rather than silently skipping them", async () => {
  const result = await parse("a,b\n\n");
  assert.equal(result.status, "invalid_input");
  if (result.status === "invalid_input") assert.equal(result.error.code, "INCONSISTENT_COLUMN_COUNT");
});

test("parses a synthetic generic POS fixture without assuming a vendor schema", async () => {
  const { readFile } = await import("node:fs/promises");
  const { fileURLToPath } = await import("node:url");
  const path = fileURLToPath(new URL("../../test/fixtures/pos-generic-edge-cases.synthetic.csv", import.meta.url));
  const content = await readFile(path);
  const result = await parseCsv(Readable.from([content]), { delimiter: ";", header: "present" });
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.equal(result.records[0]?.values[0], "001");
  assert.equal(result.records[1]?.values[3], "Baris kedua\nmasih bagian dari catatan");
});


test("preserves formula-leading cell text without import-time rewriting", async () => {
  const result = await parse('value\n"=HYPERLINK(""https://example.invalid"")"\n');
  assert.equal(result.status, "success");
  if (result.status === "success") {
    assert.equal(result.records[0]?.values[0], '=HYPERLINK("https://example.invalid")');
  }
});

test("handles LF and CRLF record endings", async () => {
  const lf = await parse("a,b\n1,2\n");
  const crlf = await parse("a,b\r\n1,2\r\n");
  assert.equal(lf.status, "success");
  assert.equal(crlf.status, "success");
});


test("handles UTF-8 code points and BOM split across stream chunks", async () => {
  const payload = Buffer.from("\uFEFFid,name\n1,東京\n", "utf8");
  const tokyoOffset = payload.indexOf(Buffer.from("東", "utf8"));
  const bomChunks = [payload.subarray(0, 1), payload.subarray(1, 2), payload.subarray(2, tokyoOffset + 1), payload.subarray(tokyoOffset + 1)];
  const result = await parseCsv(Readable.from(bomChunks), { delimiter: ",", header: "present" });
  assert.equal(result.status, "success");
  if (result.status === "success") {
    assert.equal(result.detection.bom, true);
    assert.deepEqual(result.records[0]?.values, ["1", "東京"]);
  }
});

test("supports headerless input when the caller explicitly configures it", async () => {
  const result = await parse("001,100000\n002,0012500\n", { delimiter: ",", header: "absent" });
  assert.equal(result.status, "success");
  if (result.status === "success") {
    assert.equal(result.headers, null);
    assert.deepEqual(result.records.map((row) => row.values), [["001", "100000"], ["002", "0012500"]]);
  }
});

test("rejects invalid parser limit configuration", async () => {
  const result = await parse("a\n1\n", {
    delimiter: ",", header: "present", limits: { maxRows: -1 },
  });
  assert.equal(result.status, "invalid_input");
  if (result.status === "invalid_input") assert.equal(result.error.code, "INVALID_CONFIGURATION");
});


test("bounds sample-based dialect detection", () => {
  const detection = detectCsvDialect("a,b\n1,2\n" + "x".repeat(64 * 1024));
  assert.equal(detection.status, "ambiguous");
  assert.match(detection.reason ?? "", /64 KiB/);
});


test("bounds dialect sample by UTF-8 bytes rather than JavaScript string length", () => {
  const detection = detectCsvDialect("東京".repeat(20_000));
  assert.equal(detection.status, "ambiguous");
  assert.match(detection.reason ?? "", /64 KiB/);
});


test("returns success with warnings when a single-column empty record is preserved", async () => {
  const result = await parse("value\n\n1\n");
  assert.equal(result.status, "success_with_warnings");
  if (result.status === "success_with_warnings") {
    assert.equal(result.records[0]?.values[0], "");
    assert.equal(result.diagnostics[0]?.code, "EMPTY_RECORD");
  }
});
