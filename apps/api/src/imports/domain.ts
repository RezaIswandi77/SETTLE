export type ImportSource = "POS" | "XENDIT";

export interface MoneyText {
  /** Currency is null when the source does not explicitly define it for this field. */
  currency: string | null;
  /** Canonical decimal text, never a floating-point number. */
  amount: string | null;
  /** Exact original cell value. */
  rawAmount: string | null;
}

export interface CanonicalTransaction {
  source: ImportSource;
  sourceRecordId: string | null;
  reference: string | null;
  providerTransactionId: string | null;
  providerProductId: string | null;
  transactionKind: string | null;
  transactionStatus: string | null;
  settlementStatus: string | null;
  amount: MoneyText;
  convertedAmount: MoneyText;
  fee: MoneyText;
  feeVat: MoneyText;
  withholdingTax: MoneyText;
  netAmount: MoneyText;
  createdAt: string | null;
  paymentAt: string | null;
  settlementAt: string | null;
  estimatedSettlementAt: string | null;
  sourceTimezone: string | null;
  rawData: Record<string, string>;
}

export interface RowDiagnostic {
  code: string;
  severity: "error" | "warning";
  rowNumber: number;
  column: string | null;
  canonicalField: string | null;
  message: string;
  suggestedCorrection: string | null;
}

export interface AdaptedRow {
  rowNumber: number;
  outcome: "accepted" | "needs_review" | "rejected";
  transaction: CanonicalTransaction | null;
  diagnostics: RowDiagnostic[];
}

export interface AdapterResult {
  status: "success" | "invalid_configuration" | "invalid_structure";
  rows: AdaptedRow[];
  diagnostics: RowDiagnostic[];
  /** Set for POS output so a persisted import can identify the exact mapping profile version. */
  mappingVersion?: string;
}
