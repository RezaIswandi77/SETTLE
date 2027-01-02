export const MAX_REPORT_EXPORT_ROWS = 10_000;
const TEXT_FORMULA_PREFIX = /^[\u0000-\u0020]*[=+\-@]/;
function quote(value: string): string { return '"' + value.replace(/"/g, '""') + '"'; }
export function safeCsvText(value: string | null): string {
 const text=value??"";return quote(TEXT_FORMULA_PREFIX.test(text)?"'"+text:text);
}
export function safeCsvDecimal(value: string | null): string {
 if(value===null)return "";
 if(!/^-?[0-9]+(?:\.[0-9]+)?$/.test(value))throw new Error("Invalid canonical decimal in report export.");
 return quote(value);
}
export interface ExportTransaction {
 id:string;source:string;sourceRecordId:string|null;reference:string|null;providerTransactionId:string|null;providerProductId:string|null;
 transactionKind:string|null;transactionStatus:string|null;settlementStatus:string|null;
 amountCurrency:string|null;amountDecimal:string|null;amountRaw:string|null;convertedCurrency:string|null;convertedDecimal:string|null;
 feeCurrency:string|null;feeDecimal:string|null;feeVatCurrency:string|null;feeVatDecimal:string|null;
 withholdingTaxCurrency:string|null;withholdingTaxDecimal:string|null;netAmountCurrency:string|null;netAmountDecimal:string|null;
 sourceCreatedAt:string|null;sourcePaymentAt:string|null;sourceSettlementAt:string|null;sourceEstimatedSettlementAt:string|null;sourceTimezone:string|null;
}
const columns:Array<keyof ExportTransaction>=[
 "id","source","sourceRecordId","reference","providerTransactionId","providerProductId","transactionKind","transactionStatus","settlementStatus",
 "amountCurrency","amountDecimal","amountRaw","convertedCurrency","convertedDecimal","feeCurrency","feeDecimal","feeVatCurrency","feeVatDecimal",
 "withholdingTaxCurrency","withholdingTaxDecimal","netAmountCurrency","netAmountDecimal","sourceCreatedAt","sourcePaymentAt","sourceSettlementAt",
 "sourceEstimatedSettlementAt","sourceTimezone"
];
const decimalColumns=new Set<keyof ExportTransaction>(["amountDecimal","convertedDecimal","feeDecimal","feeVatDecimal","withholdingTaxDecimal","netAmountDecimal"]);
export function buildTransactionsCsv(rows:ExportTransaction[]):string{
 const header=columns.map(quote).join(",");
 const body=rows.map(row=>columns.map(column=>decimalColumns.has(column)?safeCsvDecimal(row[column] as string|null):safeCsvText(row[column] as string|null)).join(","));
 return [header,...body].join("\r\n")+"\r\n";
}
