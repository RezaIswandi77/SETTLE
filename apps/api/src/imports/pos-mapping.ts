import type { CsvParsedRecord } from "./csv-parser.js";
import type { AdapterResult, AdaptedRow, CanonicalTransaction } from "./domain.js";
import { makeDiagnostic } from "./diagnostics.js";
import { isCurrencyCode, moneyText, type DecimalConfig } from "./money-text.js";

export type PosCanonicalField =
  | "sourceRecordId" | "reference" | "transactionKind" | "transactionStatus"
  | "amount" | "currency" | "createdAt" | "paymentAt";

export interface PosMappingConfig {
  mappingVersion: string;
  /** Exact header names only. The adapter never guesses mappings. */
  columns: Partial<Record<PosCanonicalField, string>>;
  /** Explicit source-value maps. */
  valueMaps: {
    transactionKind: Record<string, string>;
    transactionStatus?: Record<string, string>;
  };
  decimal: DecimalConfig;
  /** Required to interpret timestamps that do not carry an explicit UTC offset. */
  sourceTimezone?: string;
}

const ALLOWED_KINDS = new Set(["PAYMENT", "REFUND", "REVERSAL", "OTHER"]);
const OFFSET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

function read(values: string[], index: number): string | null {
  return index < 0 ? null : values[index] ?? "";
}

export function mapPosRows(
  headers: string[] | null,
  records: CsvParsedRecord[],
  config: PosMappingConfig,
): AdapterResult {
  if (!config.mappingVersion.trim()) {
    return {
      status: "invalid_configuration",
      rows: [],
      diagnostics: [makeDiagnostic("POS_MAPPING_VERSION_REQUIRED", "error", 0,
        "A mapping version is required to identify the mapping configuration.")],
    };
  }
  if (!headers) {
    return {
      status: "invalid_configuration",
      rows: [],
      diagnostics: [makeDiagnostic("POS_HEADER_REQUIRED", "error", 0,
        "POS mapping requires a header row; headerless mapping is not supported.")],
    };
  }

  const configIssues = [];
  for (const field of ["amount", "currency", "transactionKind"] as const) {
    const header = config.columns[field];
    if (!header) {
      configIssues.push(makeDiagnostic("POS_MAPPING_REQUIRED", "error", 0,
        "A required canonical field has no explicit source-column mapping.",
        { canonicalField: field, suggestedCorrection: "Configure the exact source header." }));
    } else if (!headers.includes(header)) {
      configIssues.push(makeDiagnostic("POS_MAPPED_COLUMN_MISSING", "error", 0,
        "The configured source column does not exist in the uploaded CSV.",
        { column: header, canonicalField: field, suggestedCorrection: "Correct the mapping or inspect the uploaded header row." }));
    }
  }
  for (const [field, header] of Object.entries(config.columns)) {
    if (header && headers.filter((candidate) => candidate === header).length !== 1) {
      configIssues.push(makeDiagnostic("POS_MAPPING_COLUMN_AMBIGUOUS", "error", 0,
        "The configured header does not resolve to exactly one source column.",
        { column: header, canonicalField: field }));
    }
  }
  if (configIssues.length) {
    return { status: "invalid_configuration", rows: [], diagnostics: configIssues };
  }

  const indices = new Map<PosCanonicalField, number>();
  for (const [field, header] of Object.entries(config.columns) as [PosCanonicalField, string][]) {
    indices.set(field, headers.indexOf(header));
  }
  const index = (field: PosCanonicalField) => indices.get(field) ?? -1;

  const rows: AdaptedRow[] = records.map((record) => {
    const diagnostics = [];
    const rawData = Object.fromEntries(headers.map((header, i) => [header, record.values[i] ?? ""]));
    const amountRaw = read(record.values, index("amount"));
    const currencyRaw = read(record.values, index("currency"));
    const currency = currencyRaw?.trim() ?? "";
    const amount = moneyText(amountRaw, currency || null, config.decimal);
    const kindRaw = read(record.values, index("transactionKind"));
    const kind = kindRaw === null ? null : config.valueMaps.transactionKind[kindRaw] ?? null;

    if (amountRaw === null || amount.amount === null) {
      diagnostics.push(makeDiagnostic("POS_AMOUNT_INVALID", "error", record.rowNumber,
        "Amount is empty or invalid under the explicitly configured decimal convention.",
        { column: config.columns.amount ?? null, canonicalField: "amount",
          suggestedCorrection: "Correct the source value or decimal/group separator configuration." }));
    }
    if (!isCurrencyCode(currency)) {
      diagnostics.push(makeDiagnostic("POS_CURRENCY_INVALID", "error", record.rowNumber,
        "Currency must be a three-letter uppercase code.",
        { column: config.columns.currency ?? null, canonicalField: "amount.currency" }));
    }
    if (!kind || !ALLOWED_KINDS.has(kind)) {
      diagnostics.push(makeDiagnostic("POS_KIND_UNMAPPED", "error", record.rowNumber,
        "Transaction kind is not covered by the explicit payment-domain mapping.",
        { column: config.columns.transactionKind ?? null, canonicalField: "transactionKind",
          suggestedCorrection: "Map the source value explicitly to PAYMENT, REFUND, REVERSAL or OTHER. Do not equate an order/sale with a payment without verifying its semantics." }));
    }

    const statusRaw = read(record.values, index("transactionStatus"));
    const status = statusRaw === null ? null : config.valueMaps.transactionStatus?.[statusRaw] ?? null;
    if (statusRaw === null || statusRaw.trim() === "" || status === null) {
      diagnostics.push(makeDiagnostic("POS_STATUS_UNMAPPED", "warning", record.rowNumber,
        "A successful payment status is not explicitly mapped; this row requires review and will not enter automatic matching.",
        { column: config.columns.transactionStatus ?? null, canonicalField: "transactionStatus" }));
    }

    const timestamp = (field: "createdAt" | "paymentAt"): string | null => {
      const raw = read(record.values, index(field));
      if (raw === null || raw.trim() === "") return null;
      if (!OFFSET_TIMESTAMP.test(raw) && !config.sourceTimezone) {
        diagnostics.push(makeDiagnostic("POS_TIMEZONE_REQUIRED", "warning", record.rowNumber,
          "Timestamp has no explicit UTC offset and no source timezone was configured.",
          { column: config.columns[field] ?? null, canonicalField: field,
            suggestedCorrection: "Configure the source timezone or provide an ISO 8601 timestamp with offset." }));
      }
      return raw;
    };

    const createdAt = timestamp("createdAt");
    const paymentAt = timestamp("paymentAt");
    const rejected = diagnostics.some((item) => item.severity === "error");
    const transaction: CanonicalTransaction | null = rejected ? null : {
      source: "POS",
      sourceRecordId: read(record.values, index("sourceRecordId"))?.trim() || null,
      reference: read(record.values, index("reference"))?.trim() || null,
      providerTransactionId: null,
      providerProductId: null,
      transactionKind: kind,
      transactionStatus: status ?? statusRaw,
      settlementStatus: null,
      amount,
      convertedAmount: { currency: null, amount: null, rawAmount: null },
      fee: { currency: null, amount: null, rawAmount: null },
      feeVat: { currency: null, amount: null, rawAmount: null },
      withholdingTax: { currency: null, amount: null, rawAmount: null },
      netAmount: { currency: null, amount: null, rawAmount: null },
      createdAt,
      paymentAt,
      settlementAt: null,
      estimatedSettlementAt: null,
      sourceTimezone: config.sourceTimezone ?? null,
      rawData,
    };

    return {
      rowNumber: record.rowNumber,
      outcome: rejected ? "rejected" : diagnostics.length ? "needs_review" : "accepted",
      transaction,
      diagnostics,
    };
  });

  return { status: "success", rows, diagnostics: [], mappingVersion: config.mappingVersion };
}
