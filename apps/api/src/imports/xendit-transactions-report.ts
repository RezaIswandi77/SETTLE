import type { CsvParsedRecord } from "./csv-parser.js";
import type { AdapterResult, AdaptedRow, CanonicalTransaction } from "./domain.js";
import { makeDiagnostic } from "./diagnostics.js";
import { isCurrencyCode, moneyText } from "./money-text.js";

const DECIMAL_DOT = { decimalSeparator: "." as const };
const REQUIRED_HEADERS = [
  "Status", "Type", "Currency", "Amount", "Transaction Fee Amount",
  "Transaction VAT Amount", "Net Amount Currency", "Net Amount",
  "Reference", "Transaction ID", "Product ID", "Created", "Payment Date",
  "Timezone", "Settlement Status", "Settlement Date", "Estimated Settlement Date",
] as const;

const STATUSES = new Set(["FAILED", "PENDING", "SUCCESSFUL", "VOIDED"]);
const SETTLEMENT_STATUSES = new Set(["PENDING", "SETTLED"]);
const TYPES = new Set([
  "BATCH_DISBURSEMENT", "CHARGEBACK", "CHARGEBACK_REVERSAL", "DISBURSEMENT",
  "IN_PERSON_PAYMENT", "PAYMENT", "PLATFORM_FEE", "REFUND", "REVERSAL",
  "REMITTANCE_PAYOUT", "TRANSFER", "WITHDRAWAL", "OTHER",
]);

function cell(values: string[], headers: string[], name: string): string | null {
  const position = headers.indexOf(name);
  return position < 0 ? null : values[position] ?? "";
}

function providerMoney(
  values: string[],
  headers: string[],
  amountHeader: string,
  currencyHeader: string | null,
  currencyOverride?: string | null,
) {
  const raw = cell(values, headers, amountHeader);
  const sourceCurrency = currencyHeader ? cell(values, headers, currencyHeader)?.trim() || null : null;
  const currency = currencyOverride === undefined ? sourceCurrency : currencyOverride;
  return moneyText(raw, currency, DECIMAL_DOT);
}

/**
 * Adapter for Xendit's current Transactions Report format (introduced July 2026).
 * This is not the legacy report VERSION_2 API layout.
 */
export function adaptXenditTransactionsReport(
  headers: string[] | null,
  records: CsvParsedRecord[],
): AdapterResult {
  if (!headers) {
    return {
      status: "invalid_structure",
      rows: [],
      diagnostics: [makeDiagnostic("XENDIT_HEADER_REQUIRED", "error", 0,
        "The current Xendit Transactions Report requires a header row.")],
    };
  }

  const missing = REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) {
    return {
      status: "invalid_structure",
      rows: [],
      diagnostics: missing.map((header) => makeDiagnostic(
        "XENDIT_CURRENT_REPORT_COLUMN_MISSING", "error", 0,
        "A required field from the current Transactions Report layout is missing.",
        { column: header, suggestedCorrection: "Verify that this is the current Transactions Report export, not a legacy report format." },
      )),
    };
  }

  const rows: AdaptedRow[] = records.map((record) => {
    const diagnostics = [];
    const rawData = Object.fromEntries(headers.map((header, i) => [header, record.values[i] ?? ""]));
    const status = cell(record.values, headers, "Status")?.trim() ?? "";
    const kind = cell(record.values, headers, "Type")?.trim() ?? "";
    const currency = cell(record.values, headers, "Currency")?.trim() ?? "";
    const amountRaw = cell(record.values, headers, "Amount") ?? "";
    const settlementStatus = cell(record.values, headers, "Settlement Status")?.trim() ?? "";

    if (!STATUSES.has(status)) {
      diagnostics.push(makeDiagnostic("XENDIT_STATUS_UNRECOGNIZED", "warning", record.rowNumber,
        "Unrecognized transaction status; original provider value is preserved.",
        { column: "Status", canonicalField: "transactionStatus" }));
    }
    if (!TYPES.has(kind)) {
      diagnostics.push(makeDiagnostic("XENDIT_TYPE_UNRECOGNIZED", "warning", record.rowNumber,
        "Unrecognized transaction type; original provider value is preserved.",
        { column: "Type", canonicalField: "transactionKind" }));
    }
    if (settlementStatus !== "" && !SETTLEMENT_STATUSES.has(settlementStatus)) {
      diagnostics.push(makeDiagnostic("XENDIT_SETTLEMENT_STATUS_UNRECOGNIZED", "warning", record.rowNumber,
        "Unrecognized settlement status; original provider value is preserved.",
        { column: "Settlement Status", canonicalField: "settlementStatus" }));
    }
    if (!isCurrencyCode(currency)) {
      diagnostics.push(makeDiagnostic("XENDIT_CURRENCY_INVALID", "error", record.rowNumber,
        "Currency must be a three-letter uppercase code.",
        { column: "Currency", canonicalField: "amount.currency" }));
    }
    if (!amountRaw.trim() || !/^[-+]?\d+(?:\.\d+)?$/.test(amountRaw.trim())) {
      diagnostics.push(makeDiagnostic("XENDIT_AMOUNT_INVALID", "error", record.rowNumber,
        "Amount is empty or is not a valid dot-decimal value.",
        { column: "Amount", canonicalField: "amount" }));
    }

    const settlementCurrency = cell(record.values, headers, "Settlement Currency")?.trim() || null;
    const moneyFields = [
      { header: "Converted Amount", currencyHeader: "Converted Currency", field: "convertedAmount" },
      { header: "Transaction Fee Amount", currencyHeader: null, field: "fee" },
      { header: "Transaction VAT Amount", currencyHeader: null, field: "feeVat" },
      { header: "Withholding Tax Amount", currencyHeader: "Settlement Currency", field: "withholdingTax" },
      { header: "Net Amount", currencyHeader: "Net Amount Currency", field: "netAmount" },
    ] as const;
    for (const item of moneyFields) {
      const raw = cell(record.values, headers, item.header) ?? "";
      if (raw.trim() !== "" && !/^[-+]?\d+(?:\.\d+)?$/.test(raw.trim())) {
        diagnostics.push(makeDiagnostic("XENDIT_MONEY_FIELD_INVALID", "error", record.rowNumber,
          "A populated financial amount is not a valid dot-decimal value; the row cannot be auto-confirmed.",
          { column: item.header, canonicalField: item.field }));
      }
      if (raw.trim() !== "" && item.currencyHeader) {
        const fieldCurrency = cell(record.values, headers, item.currencyHeader)?.trim() ?? "";
        if (!(item.field === "withholdingTax" && fieldCurrency === "") && !isCurrencyCode(fieldCurrency)) {
          diagnostics.push(makeDiagnostic("XENDIT_MONEY_CURRENCY_INVALID", "error", record.rowNumber,
            "A populated financial amount must have a valid three-letter currency code.",
            { column: item.currencyHeader, canonicalField: item.field + ".currency" }));
        }
      }
    }
    const withholdingTaxRaw = cell(record.values, headers, "Withholding Tax Amount") ?? "";
    if (withholdingTaxRaw.trim() !== "" && !settlementCurrency) {
      diagnostics.push(makeDiagnostic("XENDIT_WITHHOLDING_CURRENCY_MISSING", "warning", record.rowNumber,
        "Withholding tax is present but Settlement Currency is empty; its currency remains unknown.",
        { column: "Settlement Currency", canonicalField: "withholdingTax.currency" }));
    }
    const transaction: CanonicalTransaction = {
      source: "XENDIT",
      sourceRecordId: cell(record.values, headers, "Transaction ID") || null,
      reference: cell(record.values, headers, "Reference") || null,
      providerTransactionId: cell(record.values, headers, "Transaction ID") || null,
      providerProductId: cell(record.values, headers, "Product ID") || null,
      transactionKind: kind || null,
      transactionStatus: status || null,
      settlementStatus: settlementStatus || null,
      amount: providerMoney(record.values, headers, "Amount", "Currency"),
      convertedAmount: providerMoney(record.values, headers, "Converted Amount", "Converted Currency"),
      // Current docs do not explicitly assign fee/VAT currency. Do not infer it.
      fee: providerMoney(record.values, headers, "Transaction Fee Amount", null, null),
      feeVat: providerMoney(record.values, headers, "Transaction VAT Amount", null, null),
      withholdingTax: providerMoney(record.values, headers, "Withholding Tax Amount", null, settlementCurrency),
      netAmount: providerMoney(record.values, headers, "Net Amount", "Net Amount Currency"),
      createdAt: cell(record.values, headers, "Created"),
      paymentAt: cell(record.values, headers, "Payment Date"),
      settlementAt: cell(record.values, headers, "Settlement Date"),
      estimatedSettlementAt: cell(record.values, headers, "Estimated Settlement Date"),
      sourceTimezone: cell(record.values, headers, "Timezone"),
      rawData,
    };

    const rejected = diagnostics.some((item) => item.severity === "error");
    return {
      rowNumber: record.rowNumber,
      outcome: rejected ? "rejected" : diagnostics.length ? "needs_review" : "accepted",
      transaction: rejected ? null : transaction,
      diagnostics,
    };
  });

  return { status: "success", rows, diagnostics: [] };
}
