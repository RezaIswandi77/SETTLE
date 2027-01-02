export const MATCHING_RULE_VERSION = "reference-amount-currency-v1";
export type MatchOutcome = "MATCHED" | "UNMATCHED" | "DISCREPANCY" | "AMBIGUOUS";
export interface MatchingTransaction {
  id: string; source: "POS" | "XENDIT"; reference: string | null;
  transactionKind: string | null; transactionStatus: string | null; settlementStatus: string | null;
  amountCurrency: string | null; amountDecimal: string | null;
}
export interface MatchingEvidence {
  algorithmVersion: string; reference: string | null; reason: string;
  candidateIds?: string[]; candidateCount?: number; candidateIdsTruncated?: boolean;
  comparison?: {
    currency: { pos: string | null; provider: string | null; equal: boolean };
    amount: { pos: string | null; provider: string | null; normalizedPos: string | null; normalizedProvider: string | null; equal: boolean };
    settlementStatus: string | null;
  };
}
export interface MatchingDecision { posTransactionId: string | null; xenditTransactionId: string | null; status: MatchOutcome; evidence: MatchingEvidence; }
export interface MatchingResult {
  ruleVersion: string; posTransactionCount: number; xenditTransactionCount: number;
  matchedCount: number; unmatchedCount: number; discrepancyCount: number; ambiguousCount: number;
  decisions: MatchingDecision[];
}
function normalizeDecimal(value: string | null): string | null {
  if (value === null || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(value)) return null;
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [integerPart = "0", fractionPart = ""] = unsigned.split(".");
  const integer = integerPart.replace(/^0+(?=\d)/, "") || "0";
  const fraction = fractionPart.replace(/0+$/, "");
  const zero = integer === "0" && fraction.length === 0;
  return (negative && !zero ? "-" : "") + integer + (fraction ? "." + fraction : "");
}
function refKey(value: string | null): string | null { const key = value?.trim() ?? ""; return key || null; }
function eligiblePos(row: MatchingTransaction): boolean {
  return row.source === "POS" && row.transactionKind === "PAYMENT" &&
    (row.transactionStatus === null || row.transactionStatus === "SUCCESSFUL");
}
function eligibleXendit(row: MatchingTransaction): boolean {
  return row.source === "XENDIT" && (row.transactionKind === "PAYMENT" || row.transactionKind === "IN_PERSON_PAYMENT") &&
    row.transactionStatus === "SUCCESSFUL";
}
function makeDecision(posId: string | null, xenditId: string | null, status: MatchOutcome, reference: string | null, reason: string,
  extras?: { candidateIds?: string[]; candidateCount?: number; comparison?: MatchingEvidence["comparison"] }): MatchingDecision {
  const candidateIds = extras?.candidateIds;
  const candidateCount = extras?.candidateCount;
  return { posTransactionId: posId, xenditTransactionId: xenditId, status,
    evidence: { algorithmVersion: MATCHING_RULE_VERSION, reference, reason,
      ...(candidateIds ? { candidateIds, ...(candidateCount !== undefined ? { candidateCount } : {}), ...(candidateCount !== undefined ? { candidateIdsTruncated: candidateCount > candidateIds.length } : {}) } : {}),
      ...(extras?.comparison ? { comparison: extras.comparison } : {}) } };
}
export function buildMatchingResults(input: MatchingTransaction[]): MatchingResult {
  const pos = input.filter(eligiblePos).sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const xendit = input.filter(eligibleXendit).sort((a,b)=>a.id.localeCompare(b.id));
  const posGroups = new Map<string, MatchingTransaction[]>(), xenditGroups = new Map<string, MatchingTransaction[]>();
  const addToGroup = (groups: Map<string, MatchingTransaction[]>, key: string, row: MatchingTransaction) => {
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  };
  for (const row of pos) { const key=refKey(row.reference); if(key) addToGroup(posGroups,key,row); }
  for (const row of xendit) { const key=refKey(row.reference); if(key) addToGroup(xenditGroups,key,row); }
  const decisions: MatchingDecision[]=[];
  for (const row of pos) {
    const reference=refKey(row.reference);
    if(!reference){decisions.push(makeDecision(row.id,null,"UNMATCHED",null,"MISSING_REFERENCE"));continue;}
    const posCandidates=posGroups.get(reference)??[], providerCandidates=xenditGroups.get(reference)??[];
    if(providerCandidates.length===0){decisions.push(makeDecision(row.id,null,"UNMATCHED",reference,"NO_PROVIDER_CANDIDATE"));continue;}
    if(posCandidates.length!==1||providerCandidates.length!==1){
      const candidateIds=[...posCandidates.slice(0,50).map(item=>item.id),...providerCandidates.slice(0,50).map(item=>item.id)];
      decisions.push(makeDecision(row.id,null,"AMBIGUOUS",reference,"REFERENCE_NOT_UNIQUE",{
        candidateIds,candidateCount:posCandidates.length+providerCandidates.length
      }));continue;
    }
    const provider=providerCandidates[0]!;
    const posAmount=normalizeDecimal(row.amountDecimal), providerAmount=normalizeDecimal(provider.amountDecimal);
    const currencyEqual=row.amountCurrency!==null&&row.amountCurrency===provider.amountCurrency;
    const amountEqual=posAmount!==null&&providerAmount!==null&&posAmount===providerAmount;
    const comparison={currency:{pos:row.amountCurrency,provider:provider.amountCurrency,equal:currencyEqual},
      amount:{pos:row.amountDecimal,provider:provider.amountDecimal,normalizedPos:posAmount,normalizedProvider:providerAmount,equal:amountEqual},
      settlementStatus:provider.settlementStatus};
    const reason=!currencyEqual?"CURRENCY_MISMATCH":!amountEqual?"AMOUNT_MISMATCH":"REFERENCE_CURRENCY_AMOUNT_EXACT";
    decisions.push(makeDecision(row.id,provider.id,currencyEqual&&amountEqual?"MATCHED":"DISCREPANCY",reference,reason,{comparison}));
  }
  for(const row of xendit){
    const reference=refKey(row.reference);
    if(!reference) decisions.push(makeDecision(null,row.id,"UNMATCHED",null,"MISSING_REFERENCE"));
    else if(!posGroups.has(reference)) decisions.push(makeDecision(null,row.id,"UNMATCHED",reference,"NO_POS_CANDIDATE"));
  }
  const count=(status:MatchOutcome)=>decisions.filter(x=>x.status===status).length;
  return {ruleVersion:MATCHING_RULE_VERSION,posTransactionCount:pos.length,xenditTransactionCount:xendit.length,
    matchedCount:count("MATCHED"),unmatchedCount:count("UNMATCHED"),discrepancyCount:count("DISCREPANCY"),
    ambiguousCount:count("AMBIGUOUS"),decisions};
}
