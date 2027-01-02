import assert from "node:assert/strict";
import test from "node:test";
import { buildMatchingResults, MATCHING_RULE_VERSION, type MatchingTransaction } from "./engine.js";
function tx(overrides: Partial<MatchingTransaction> & Pick<MatchingTransaction,"id"|"source">): MatchingTransaction {
 const {id,source,...rest}=overrides;
 return {id,source,reference:"ORDER-1",transactionKind:"PAYMENT",
 transactionStatus:"SUCCESSFUL",settlementStatus:source==="XENDIT"?"PENDING":null,
 amountCurrency:"IDR",amountDecimal:"100.00",...rest};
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

test("bounds ambiguous candidate evidence and handles 10,000 rows without quadratic group copies",()=>{
 const pos=Array.from({length:5000},(_,index)=>tx({id:"p-"+String(index).padStart(5,"0"),source:"POS"}));
 const xendit=Array.from({length:5000},(_,index)=>tx({id:"x-"+String(index).padStart(5,"0"),source:"XENDIT"}));
 const result=buildMatchingResults([...pos,...xendit]);
 assert.equal(result.posTransactionCount,5000);
 assert.equal(result.xenditTransactionCount,5000);
 assert.equal(result.ambiguousCount,5000);
 assert.equal(result.decisions[0]?.evidence.candidateCount,10000);
 assert.equal(result.decisions[0]?.evidence.candidateIds?.length,100);
 assert.ok(result.decisions[0]?.evidence.candidateIds?.some(id=>id.startsWith("x-")));
 assert.equal(result.decisions[0]?.evidence.candidateIdsTruncated,true);
});

test("excludes POS rows with missing or non-successful payment status",()=>{
 const r=buildMatchingResults([
  tx({id:"p-missing",source:"POS",transactionStatus:null}),
  tx({id:"p-pending",source:"POS",transactionStatus:"PENDING"}),
  tx({id:"x",source:"XENDIT"})
 ]);
 assert.equal(r.posTransactionCount,0);
 assert.equal(r.xenditTransactionCount,1);
 assert.equal(r.decisions.length,1);
 assert.equal(r.decisions[0]?.status,"UNMATCHED");
});
