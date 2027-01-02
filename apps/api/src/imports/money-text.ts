export interface DecimalConfig {
  decimalSeparator: "." | ",";
  groupSeparator?: "," | "." | " " | "_";
}

/**
 * Converts an explicitly configured decimal representation to canonical decimal
 * text. No Number/parseFloat/BigInt conversion is performed.
 */
export function normalizeDecimalText(raw: string, config: DecimalConfig): string | null {
  const input = raw.trim();
  if (!input) return null;
  if (config.groupSeparator === config.decimalSeparator) return null;

  let value = input;
  let sign = "";
  if (value.startsWith("-") || value.startsWith("+")) {
    sign = value[0] === "-" ? "-" : "";
    value = value.slice(1);
  }
  if (!value) return null;

  const decimalParts = value.split(config.decimalSeparator);
  if (decimalParts.length > 2) return null;
  const integer = decimalParts[0] ?? "";
  const fraction = decimalParts[1];
  if (fraction !== undefined && !/^\d+$/.test(fraction)) return null;

  let digits = integer;
  const group = config.groupSeparator;
  if (group && integer.includes(group)) {
    const chunks = integer.split(group);
    if (!/^[0-9]{1,3}$/.test(chunks[0] ?? "") ||
        chunks.slice(1).some((chunk) => !/^\d{3}$/.test(chunk))) return null;
    digits = chunks.join("");
  }
  if (!/^\d+$/.test(digits)) return null;

  const normalizedInteger = digits.replace(/^0+(?=\d)/, "");
  return sign + normalizedInteger + (fraction === undefined ? "" : "." + fraction);
}

export function isCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}

export function moneyText(
  raw: string | null,
  currency: string | null,
  decimal: DecimalConfig,
) {
  return {
    currency,
    amount: raw === null ? null : normalizeDecimalText(raw, decimal),
    rawAmount: raw,
  };
}
