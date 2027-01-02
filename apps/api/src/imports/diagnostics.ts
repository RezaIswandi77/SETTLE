import type { RowDiagnostic } from "./domain.js";

export function makeDiagnostic(
  code: string,
  severity: RowDiagnostic["severity"],
  rowNumber: number,
  message: string,
  options: {
    column?: string | null;
    canonicalField?: string | null;
    suggestedCorrection?: string | null;
  } = {},
): RowDiagnostic {
  return {
    code,
    severity,
    rowNumber,
    column: options.column ?? null,
    canonicalField: options.canonicalField ?? null,
    message,
    suggestedCorrection: options.suggestedCorrection ?? null,
  };
}
