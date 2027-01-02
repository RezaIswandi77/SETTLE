export type Account = { user: { id: string; email: string }; workspace: { id: string; name: string } };
export type Reconciliation = { id: string; name: string; createdAt: string };
export type InspectResult = {
  headers: string[] | null;
  sampleRows: { rowNumber: number; values: string[] }[];
  rowCount: number;
  bytesRead: number;
  detection: { delimiter: string | null; lineEnding: string; bom: boolean };
};
export type ImportBatch = {
  id: string; source: string; status: string; originalFileName: string; rowCount: number;
  acceptedCount: number; reviewCount: number; rejectedCount: number; expiresAt: string | null; createdAt: string;
};
export type MatchingRun = {
  id: string; ruleVersion: string; posTransactionCount: number; xenditTransactionCount: number;
  matchedCount: number; unmatchedCount: number; discrepancyCount: number; ambiguousCount: number;
  startedAt: string; completedAt: string;
};
export type ReportSummary = {
  totalTransactions: number; legacyExcludedCount: number;
  totals: {
    source: string; currency: string | null; transactionKind: string | null; transactionStatus: string | null;
    transactionCount: number; amountCount: number; invalidAmountCount: number; totalAmount: string | null;
  }[];
  latestMatchingRun: MatchingRun | null;
  investigations: { status: string; count: number }[];
};
export type InvestigationCase = {
  id: string; matchResultId: string; status: string; resolutionCode: string | null;
  resolutionNote: string | null; resolvedAt: string | null; createdAt: string;
};
export type InvestigationDetail = InvestigationCase & {
  events: {
    id: string; eventType: string; fromStatus: string | null; toStatus: string | null;
    note: string | null; resolutionCode: string | null; createdAt: string; actor: { email: string };
  }[];
  matchResult: { status: string; ruleVersion: string; evidence: unknown };
};
export type MatchingResultRow = {
  id: string; posTransactionId: string | null; xenditTransactionId: string | null; status: string;
  evidence: {
    reference: string | null; reason: string;
    comparison?: {
      currency: { pos: string | null; provider: string | null };
      amount: { pos: string | null; provider: string | null };
      settlementStatus: string | null;
    };
  };
};
export type ImportRow = {
  id: string; rowNumber: number; outcome: string; rawData: Record<string, string>;
  canonicalData: unknown;
  diagnostics: { code: string; severity: string; message: string; suggestedCorrection: string | null }[];
};
