import { parse as createParser } from "csv-parse";
import { parse as parseSample } from "csv-parse/sync";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export type CsvDelimiter = "," | ";" | "\t" | "|";
export type CsvHeaderMode = "present" | "absent";

export interface CsvParserLimits {
  maxFileBytes: number;
  maxRows: number;
  maxColumns: number;
  maxHeaderLength: number;
  maxFieldLength: number;
  maxRecordSize: number;
}

export interface CsvParserConfig {
  delimiter?: CsvDelimiter;
  header?: CsvHeaderMode;
  limits?: Partial<CsvParserLimits>;
}

export interface CsvDetectionResult {
  status: "detected" | "ambiguous";
  delimiter: CsvDelimiter | null;
  candidates: CsvDelimiter[];
  encoding: "UTF-8" | "unknown";
  bom: boolean;
  lineEnding: "CRLF" | "LF" | "CR" | "mixed" | "unknown";
  quoteCharacter: '"' ;
  headerPresence: "requires_explicit_configuration";
  reason?: string;
}

export interface CsvParsedRecord {
  /** Logical CSV record number. Header is record 1 when configured as present. */
  rowNumber: number;
  /** Physical line on which this logical record ends. */
  physicalLineEnd: number;
  values: string[];
  /** Original record text as reported by csv-parse; no value normalization is applied. */
  rawRecord: string;
}

export interface CsvDiagnostic {
  code: "EMPTY_RECORD";
  rowNumber: number;
  message: string;
}

export interface CsvFatalError {
  code:
    | "INVALID_CONFIGURATION"
    | "DELIMITER_REQUIRED"
    | "HEADER_MODE_REQUIRED"
    | "INVALID_UTF8"
    | "EMPTY_FILE"
    | "MISSING_HEADER"
    | "EMPTY_HEADER"
    | "DUPLICATE_HEADER"
    | "INCONSISTENT_COLUMN_COUNT"
    | "TOO_MANY_COLUMNS"
    | "HEADER_TOO_LONG"
    | "FIELD_TOO_LONG"
    | "TOO_MANY_ROWS"
    | "FILE_TOO_LARGE"
    | "RECORD_TOO_LARGE"
    | "MALFORMED_CSV";
  message: string;
  rowNumber?: number;
  columnIndex?: number;
}

export type CsvParseResult =
  | {
      status: "success";
      headers: string[] | null;
      records: CsvParsedRecord[];
      diagnostics: CsvDiagnostic[];
      detection: CsvDetectionResult;
      bytesRead: number;
    }
  | {
      status: "success_with_warnings";
      headers: string[] | null;
      records: CsvParsedRecord[];
      diagnostics: CsvDiagnostic[];
      detection: CsvDetectionResult;
      bytesRead: number;
    }
  | {
      status: "ambiguous_configuration";
      error: CsvFatalError;
      detection: CsvDetectionResult;
      bytesRead: number;
    }
  | {
      status: "invalid_input";
      error: CsvFatalError;
      detection: CsvDetectionResult;
      bytesRead: number;
    }
  | {
      status: "resource_limit_exceeded";
      error: CsvFatalError;
      detection: CsvDetectionResult;
      bytesRead: number;
    }
  | {
      status: "parsing_failure";
      error: CsvFatalError;
      detection: CsvDetectionResult;
      bytesRead: number;
    };

const DEFAULT_LIMITS: CsvParserLimits = {
  maxFileBytes: 10 * 1024 * 1024,
  maxRows: 10_000,
  maxColumns: 100,
  maxHeaderLength: 256,
  maxFieldLength: 16 * 1024,
  maxRecordSize: 64 * 1024,
};

const DELIMITERS: CsvDelimiter[] = [",", ";", "\t", "|"];

class CsvLimitError extends Error {
  constructor(
    readonly code: "FILE_TOO_LARGE" | "RECORD_TOO_LARGE" | "TOO_MANY_ROWS" | "TOO_MANY_COLUMNS" | "HEADER_TOO_LONG" | "FIELD_TOO_LONG",
    message: string,
    readonly rowNumber?: number,
    readonly columnIndex?: number,
  ) {
    super(message);
  }
}

function lineEndingOf(sample: string): CsvDetectionResult["lineEnding"] {
  const crlf = (sample.match(/\r\n/g) ?? []).length;
  const withoutCrlf = sample.replace(/\r\n/g, "");
  const lf = (withoutCrlf.match(/\n/g) ?? []).length;
  const cr = (withoutCrlf.match(/\r/g) ?? []).length;
  const kinds = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length;
  if (kinds === 0) return "unknown";
  if (kinds > 1) return "mixed";
  if (crlf > 0) return "CRLF";
  if (lf > 0) return "LF";
  return "CR";
}

/**
 * Conservative sample-based dialect detection. Header presence is deliberately
 * not inferred: arbitrary first-row values cannot reliably prove a header.
 */
export function detectCsvDialect(sample: string): CsvDetectionResult {
  if (sample.length > 64 * 1024) {
    return {
      status: "ambiguous",
      delimiter: null,
      candidates: [],
      encoding: "UTF-8",
      bom: sample.startsWith("\uFEFF"),
      lineEnding: lineEndingOf(sample.slice(0, 64 * 1024)),
      quoteCharacter: '"',
      headerPresence: "requires_explicit_configuration",
      reason: "Dialect detection sample exceeds the 64 KiB inspection limit.",
    };
  }
  const bom = sample.startsWith("\uFEFF");
  const content = bom ? sample.slice(1) : sample;
  const candidates: CsvDelimiter[] = [];

  for (const delimiter of DELIMITERS) {
    try {
      const rows = parseSample(content, {
        delimiter,
        bom: true,
        columns: false,
        skip_empty_lines: false,
        relax_column_count: true,
        to: 8,
        max_record_size: 64 * 1024,
      }) as string[][];
      const widths = rows
        .filter((row) => row.some((cell) => cell.length > 0))
        .map((row) => row.length);
      if (widths.length >= 2 && widths[0] !== undefined && widths[0] > 1 &&
          widths.every((width) => width === widths[0])) {
        candidates.push(delimiter);
      }
    } catch {
      // A malformed or incomplete sample is not evidence for this delimiter.
    }
  }

  const lineEnding = lineEndingOf(content);
  const unique = candidates.length === 1;
  return {
    status: unique && lineEnding !== "mixed" ? "detected" : "ambiguous",
    delimiter: unique && lineEnding !== "mixed" ? candidates[0] ?? null : null,
    candidates,
    encoding: "UTF-8",
    bom,
    lineEnding,
    quoteCharacter: '"',
    headerPresence: "requires_explicit_configuration",
    ...(!unique
      ? { reason: candidates.length === 0 ? "No delimiter could be identified conservatively." : "Multiple delimiters are plausible." }
      : lineEnding === "mixed" ? { reason: "Mixed line endings require explicit review." } : {}),
  };
}

function makeDetection(delimiter: CsvDelimiter | null, bom: boolean): CsvDetectionResult {
  return {
    status: delimiter ? "detected" : "ambiguous",
    delimiter,
    candidates: delimiter ? [delimiter] : [],
    encoding: "UTF-8",
    bom,
    lineEnding: "unknown",
    quoteCharacter: '"',
    headerPresence: "requires_explicit_configuration",
    ...(!delimiter ? { reason: "A delimiter must be supplied or detected from a representative sample." } : {}),
  };
}

function countLineBreaks(value: string): number {
  return (value.match(/\r\n|\r|\n/g) ?? []).length;
}

function classifyError(error: unknown): CsvFatalError {
  if (error instanceof CsvLimitError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.rowNumber === undefined ? {} : { rowNumber: error.rowNumber }),
      ...(error.columnIndex === undefined ? {} : { columnIndex: error.columnIndex }),
    };
  }
  if (error instanceof TypeError && /encoded data|encoding/i.test(error.message)) {
    return { code: "INVALID_UTF8", message: "Input is not valid UTF-8." };
  }
  if (error instanceof Error && "code" in error) {
    const parserCode = String((error as Error & { code?: unknown }).code);
    if (parserCode === "CSV_RECORD_INCONSISTENT_FIELDS_LENGTH" ||
        parserCode === "CSV_RECORD_INCONSISTENT_COLUMNS") {
      return { code: "INCONSISTENT_COLUMN_COUNT", message: "A record has a different number of fields than the header." };
    }
    if (parserCode === "CSV_MAX_RECORD_SIZE") {
      return { code: "RECORD_TOO_LARGE", message: "A CSV record exceeded the configured maximum size." };
    }
    return { code: "MALFORMED_CSV", message: "CSV syntax is malformed." };
  }
  return { code: "MALFORMED_CSV", message: "CSV input could not be parsed." };
}

async function* decodeUtf8(
  input: AsyncIterable<Uint8Array>,
  maxFileBytes: number,
  byteCounter: { value: number },
  detection: CsvDetectionResult,
  sample: { value: string },
): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const prefix: number[] = [];
  let bomChecked = false;
  for await (const chunk of input) {
    if (!(chunk instanceof Uint8Array)) {
      throw new TypeError("CSV input chunks must be Uint8Array values.");
    }
    if (!bomChecked) {
      for (const byte of chunk) {
        if (prefix.length < 3) prefix.push(byte);
        else break;
      }
      if (prefix.length === 3) {
        detection.bom = prefix[0] === 0xef && prefix[1] === 0xbb && prefix[2] === 0xbf;
        bomChecked = true;
      }
    }
    byteCounter.value += chunk.byteLength;
    if (byteCounter.value > maxFileBytes) {
      throw new CsvLimitError("FILE_TOO_LARGE", "CSV file exceeds the configured byte limit.");
    }
    try {
      const text = decoder.decode(chunk, { stream: true });
      if (sample.value.length < 64 * 1024) sample.value += text.slice(0, 64 * 1024 - sample.value.length);
      if (text.length > 0) yield text;
    } catch {
      throw new TypeError("Invalid encoded data: expected UTF-8.");
    }
  }
  try {
    const tail = decoder.decode();
    if (sample.value.length < 64 * 1024) sample.value += tail.slice(0, 64 * 1024 - sample.value.length);
    detection.lineEnding = lineEndingOf(sample.value);
    if (tail.length > 0) yield tail;
  } catch {
    throw new TypeError("Invalid encoded data: incomplete UTF-8 sequence.");
  }
}

/**
 * Parses a byte stream as UTF-8 CSV. The input is consumed incrementally;
 * returned records are materialized only up to the configured row/file limits.
 */
export async function parseCsv(
  input: AsyncIterable<Uint8Array> | Readable,
  config: CsvParserConfig,
): Promise<CsvParseResult> {
  const limits: CsvParserLimits = { ...DEFAULT_LIMITS, ...config.limits };
  const byteCounter = { value: 0 };
  const detection = makeDetection(config.delimiter ?? null, false);
  const sample = { value: "" };

  if (!config.delimiter || !DELIMITERS.includes(config.delimiter)) {
    return {
      status: "ambiguous_configuration",
      error: { code: "DELIMITER_REQUIRED", message: "A supported delimiter (comma, semicolon, tab or pipe) must be configured." },
      detection,
      bytesRead: 0,
    };
  }
  if (config.header !== "present" && config.header !== "absent") {
    return {
      status: "ambiguous_configuration",
      error: { code: "HEADER_MODE_REQUIRED", message: "Header presence cannot be inferred reliably; configure header as present or absent." },
      detection,
      bytesRead: 0,
    };
  }
  const invalidLimit = Object.entries(limits).find(([key, value]) =>
    !Number.isSafeInteger(value) || value < (key === "maxRows" ? 0 : 1),
  );
  if (invalidLimit) {
    return {
      status: "invalid_input",
      error: { code: "INVALID_CONFIGURATION", message: `Parser limit ${invalidLimit[0]} must be a valid positive safe integer.` },
      detection,
      bytesRead: 0,
    };
  }

  const parser = createParser({
    delimiter: config.delimiter,
    bom: true,
    columns: false,
    cast: false,
    raw: true,
    info: true,
    skip_empty_lines: false,
    relax_column_count: false,
    max_record_size: limits.maxRecordSize,
  });

  const decoded = Readable.from(decodeUtf8(input, limits.maxFileBytes, byteCounter, detection, sample));
  const streamCompletion = pipeline(decoded, parser);
  let streamError: unknown;
  void streamCompletion.catch((error: unknown) => { streamError = error; });

  let headers: string[] | null = null;
  let logicalRecordNumber = 0;
  const records: CsvParsedRecord[] = [];
  const diagnostics: CsvDiagnostic[] = [];

  try {
    for await (const item of parser as AsyncIterable<{ record: string[]; raw: string; info: { lines: number } }>) {
      logicalRecordNumber += 1;
      const values = item.record;
      const rowNumber = logicalRecordNumber;
      const physicalLineEnd = item.info.lines;
      const rawRecord = item.raw;

      if (values.length > limits.maxColumns) {
        throw new CsvLimitError("TOO_MANY_COLUMNS", "CSV record exceeds the configured column limit.", rowNumber);
      }

      if (config.header === "present" && logicalRecordNumber === 1) {
        if (values.length === 0) {
          return {
            status: "invalid_input",
            error: { code: "MISSING_HEADER", message: "CSV header row is missing." },
            detection,
            bytesRead: byteCounter.value,
          };
        }
        const emptyIndex = values.findIndex((value) => value.trim().length === 0);
        if (emptyIndex >= 0) {
          return {
            status: "invalid_input",
            error: { code: "EMPTY_HEADER", message: "CSV contains an empty or whitespace-only header.", rowNumber, columnIndex: emptyIndex },
            detection,
            bytesRead: byteCounter.value,
          };
        }
        const duplicateIndex = values.findIndex((value, index) => values.indexOf(value) !== index);
        if (duplicateIndex >= 0) {
          return {
            status: "invalid_input",
            error: { code: "DUPLICATE_HEADER", message: "CSV contains duplicate header names.", rowNumber, columnIndex: duplicateIndex },
            detection,
            bytesRead: byteCounter.value,
          };
        }
        const tooLongIndex = values.findIndex((value) => value.length > limits.maxHeaderLength);
        if (tooLongIndex >= 0) {
          throw new CsvLimitError("HEADER_TOO_LONG", "CSV header exceeds the configured maximum length.", rowNumber, tooLongIndex);
        }
        headers = [...values];
        continue;
      }

      const expectedColumns = headers?.length;
      if (expectedColumns !== undefined && values.length !== expectedColumns) {
        return {
          status: "invalid_input",
          error: { code: "INCONSISTENT_COLUMN_COUNT", message: "A record has a different number of fields than the header.", rowNumber },
          detection,
          bytesRead: byteCounter.value,
        };
      }

      const longFieldIndex = values.findIndex((value) => value.length > limits.maxFieldLength);
      if (longFieldIndex >= 0) {
        throw new CsvLimitError("FIELD_TOO_LONG", "CSV field exceeds the configured maximum length.", rowNumber, longFieldIndex);
      }

      const dataRowCount = records.length + 1;
      if (dataRowCount > limits.maxRows) {
        throw new CsvLimitError("TOO_MANY_ROWS", "CSV exceeds the configured row limit.", rowNumber);
      }

      if (rawRecord.trim() === "") {
        diagnostics.push({ code: "EMPTY_RECORD", rowNumber, message: "Empty physical record was preserved as parsed data." });
      }

      records.push({
        rowNumber,
        physicalLineEnd,
        values: [...values],
        rawRecord,
      });
    }

    await streamCompletion;

    if (logicalRecordNumber === 0) {
      return {
        status: "invalid_input",
        error: { code: "EMPTY_FILE", message: "CSV file is empty." },
        detection,
        bytesRead: byteCounter.value,
      };
    }
    if (config.header === "present" && headers === null) {
      return {
        status: "invalid_input",
        error: { code: "MISSING_HEADER", message: "CSV header row is missing." },
        detection,
        bytesRead: byteCounter.value,
      };
    }

    return {
      status: diagnostics.length > 0 ? "success_with_warnings" : "success",
      headers,
      records,
      diagnostics,
      detection,
      bytesRead: byteCounter.value,
    };
  } catch (error) {
    const fatal = classifyError(streamError ?? error);
    if (fatal.code === "INVALID_UTF8") detection.encoding = "unknown";
    const status = fatal.code === "FILE_TOO_LARGE" || fatal.code === "TOO_MANY_ROWS" ||
      fatal.code === "TOO_MANY_COLUMNS" || fatal.code === "HEADER_TOO_LONG" ||
      fatal.code === "FIELD_TOO_LONG" || fatal.code === "RECORD_TOO_LARGE"
      ? "resource_limit_exceeded" as const
      : fatal.code === "INVALID_UTF8" || fatal.code === "EMPTY_FILE" ||
        fatal.code === "INCONSISTENT_COLUMN_COUNT" || fatal.code === "DUPLICATE_HEADER" ||
        fatal.code === "EMPTY_HEADER" || fatal.code === "MISSING_HEADER"
        ? "invalid_input" as const
        : "parsing_failure" as const;
    return { status, error: fatal, detection, bytesRead: byteCounter.value };
  } finally {
    decoded.destroy();
    parser.destroy();
  }
}
