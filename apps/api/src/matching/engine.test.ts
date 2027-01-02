import assert from "node:assert/strict";
import test from "node:test";
import { buildMatchingResults, MATCHING_RULE_VERSION, type MatchingTransaction } from "./engine.js";
function tx(overrides: Partial<MatchingTransaction> & Pick<MatchingTransaction,"id"|"source">): MatchingTransaction {
 return {id:overrides.id,source:overrides.source,reference:"ORDER-1",transactionKind:"PAYMENT",
 transactionStatus:overrides.source==="POS"?null:"SUCCESSFUL",settlementStatus:overrides.source==="XENDIT"?"PENDING":null,
 amountCurrency:"IDR",amountDecimal:"100.00",...overrides};
}
test("matches exact reference, currency and decimal without float conversion",()=>{
 const r=buildMatchingResults([tx({id:"p",source:"POS",amountDecimal:"00100.0000"}),tx({id:"x",source:"XENDIT",amountDecimal:"100"})]);
 assert.equal(r.ruleVersion,MATCHING_RULE_VERSION);assert.equal(r.matchedCount,1);assert.equal(r.decisions[0]?.status,"MATCHED");
 assert.equal(r.decisions[0]?.evidence.comparison?.settlementStatus,"PENDING");
});
test("does not match on amount alone when references differ",()=>{
 const r=buildMatchingResults([tx({id:"p",source:"POS",reference:"A"}),tx({id:"x",source:"XENDIT",reference:"B"})]);
 assert.equal(r.matchedCount,0);assert.equal(r.unmatchedCount,2);
});
test("marks duplicate references ambiguous instead of choosing a candidate",()=>{
 const r=buildMatchingResults([tx({id:"p1",source:"POS"}),tx({id:"p2",source:"POS"}),tx({id:"x",source:"XENDIT"})]);
 assert.equal(r.ambiguousCount,2);assert.ok(r.decisions.every(x=>x.status==="AMBIGUOUS"));
});
test("reports amount and currency differences as discrepancies",()=>{
 const r=buildMatchingResults([tx({id:"p",source:"POS",amountDecimal:"99.99"}),tx({id:"x",source:"XENDIT",amountCurrency:"USD"})]);
 assert.equal(r.discrepancyCount,1);assert.equal(r.decisions[0]?.evidence.reason,"CURRENCY_MISMATCH");
});
test("excludes non-successful provider records and non-payment types",()=>{
 const r=buildMatchingResults([tx({id:"p",source:"POS"}),tx({id:"x1",source:"XENDIT",transactionStatus:"PENDING"}),tx({id:"x2",source:"XENDIT",transactionKind:"REFUND"})]);
 assert.equal(r.xenditTransactionCount,0);assert.equal(r.unmatchedCount,1);
});
