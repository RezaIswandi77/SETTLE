import assert from "node:assert/strict";
import test from "node:test";
import { buildTransactionsCsv, safeCsvText, safeCsvDecimal } from "./csv.js";
test("CSV text fields neutralize spreadsheet formula prefixes",()=>{
 assert.equal(safeCsvText("=HYPERLINK(1)"),'"\'=HYPERLINK(1)"');
 assert.equal(safeCsvText("  +SUM(A1:A2)"),'"\'  +SUM(A1:A2)"');
 assert.equal(safeCsvText("normal, value"),'"normal, value"');
 assert.equal(safeCsvText("\\t=SUM(A1:A2)"),'"\'\\t=SUM(A1:A2)"');
});
test("canonical numeric strings remain numeric and malformed decimals fail closed",()=>{
 assert.equal(safeCsvDecimal("-123.450"),'"-123.450"');
 assert.throws(()=>safeCsvDecimal("1+cmd"),/Invalid canonical decimal/);
});
test("transaction export omits raw JSON and quotes every field",()=>{
 const csv=buildTransactionsCsv([{id:"tx-1",source:"POS",sourceRecordId:null,reference:"=1+1",providerTransactionId:null,providerProductId:null,
 transactionKind:"PAYMENT",transactionStatus:"SUCCESSFUL",settlementStatus:null,amountCurrency:"IDR",amountDecimal:"10.00",amountRaw:"10,00",
 convertedCurrency:null,convertedDecimal:null,feeCurrency:null,feeDecimal:null,feeVatCurrency:null,feeVatDecimal:null,withholdingTaxCurrency:null,
 withholdingTaxDecimal:null,netAmountCurrency:null,netAmountDecimal:null,sourceCreatedAt:null,sourcePaymentAt:null,sourceSettlementAt:null,
 sourceEstimatedSettlementAt:null,sourceTimezone:null}]);
 assert.match(csv,/"'\=1\+1"/);assert.match(csv,/"10.00"/);assert.doesNotMatch(csv,/rawData/);
});
