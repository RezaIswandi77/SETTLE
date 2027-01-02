import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "../workspaces/scope.js";
import { buildTransactionsCsv, MAX_REPORT_EXPORT_ROWS } from "./csv.js";
export const reportRouter=Router({mergeParams:true});
async function authorized(request:any,response:any){
 const scope=getWorkspaceScope(request,response);if(!scope)return null;
 const reconciliation=await prisma.reconciliation.findFirst({where:{id:request.params.reconciliationId,workspaceId:scope.workspaceId},select:{id:true}});
 if(!reconciliation){response.status(404).json({error:{code:"RECONCILIATION_NOT_FOUND",message:"Rekonsiliasi tidak ditemukan."}});return null;}
 return reconciliation;
}
reportRouter.get("/summary",async(request,response,next)=>{
 try{
  const reconciliation=await authorized(request,response);if(!reconciliation)return;
  const totals=await prisma.$queryRawUnsafe<Array<{source:string;currency:string|null;transactionKind:string|null;transactionStatus:string|null;transactionCount:bigint;amountCount:bigint;invalidAmountCount:bigint;totalAmount:string|null}>>(
   'SELECT t."source"::text AS source,t."amountCurrency" AS currency,t."transactionKind",t."transactionStatus",COUNT(*)::bigint AS "transactionCount",COUNT(*) FILTER (WHERE t."amountDecimal" ~ $2)::bigint AS "amountCount",COUNT(*) FILTER (WHERE t."amountDecimal" IS NOT NULL AND t."amountDecimal" !~ $2)::bigint AS "invalidAmountCount",SUM(CASE WHEN t."amountDecimal" ~ $2 THEN CAST(t."amountDecimal" AS NUMERIC) END)::text AS "totalAmount" FROM "Transaction" t INNER JOIN "ImportBatch" b ON b."id"=t."importBatchId" AND b."reconciliationId"=t."reconciliationId" WHERE t."reconciliationId" = $1 AND b."status" = \'COMMITTED\' AND t."amountDecimal" IS NOT NULL GROUP BY t."source",t."amountCurrency",t."transactionKind",t."transactionStatus" ORDER BY t."source",t."amountCurrency",t."transactionKind",t."transactionStatus"',
   reconciliation.id, "^-?[0-9]+(\\.[0-9]+)?$"
  );
  const [latestRun,investigations,totalTransactions,legacyExcludedCount]=await Promise.all([
   prisma.matchingRun.findFirst({where:{reconciliationId:reconciliation.id},orderBy:{startedAt:"desc"},select:{id:true,ruleVersion:true,startedAt:true,matchedCount:true,unmatchedCount:true,discrepancyCount:true,ambiguousCount:true}}),
   prisma.investigationCase.groupBy({by:["status"],where:{reconciliationId:reconciliation.id},_count:{_all:true}}),
   prisma.transaction.count({where:{reconciliationId:reconciliation.id,importBatch:{is:{status:"COMMITTED"}},amountDecimal:{not:null}}}),
   prisma.transaction.count({where:{reconciliationId:reconciliation.id,importBatch:{is:{status:"COMMITTED"}},amountDecimal:null}})
  ]);
  response.json({data:{totalTransactions,legacyExcludedCount,totals:totals.map(row=>({...row,transactionCount:Number(row.transactionCount),amountCount:Number(row.amountCount),invalidAmountCount:Number(row.invalidAmountCount)})),latestMatchingRun:latestRun,
   investigations:investigations.map(row=>({status:row.status,count:row._count._all}))}});
 }catch(error){next(error);}
});
reportRouter.get("/transactions.csv",async(request,response,next)=>{
 try{
  const reconciliation=await authorized(request,response);if(!reconciliation)return;
  const count=await prisma.transaction.count({where:{reconciliationId:reconciliation.id,importBatch:{is:{status:"COMMITTED"}},amountDecimal:{not:null}}});
  if(count>MAX_REPORT_EXPORT_ROWS){response.status(413).json({error:{code:"REPORT_EXPORT_LIMIT_EXCEEDED",message:"Ekspor dibatasi 10.000 transaksi. Laporan tidak dipotong secara diam-diam."},data:{count,limit:MAX_REPORT_EXPORT_ROWS}});return;}
  const rows=await prisma.transaction.findMany({where:{reconciliationId:reconciliation.id,importBatch:{is:{status:"COMMITTED"}},amountDecimal:{not:null}},orderBy:{id:"asc"},take:MAX_REPORT_EXPORT_ROWS,
   select:{id:true,source:true,sourceRecordId:true,reference:true,providerTransactionId:true,providerProductId:true,transactionKind:true,transactionStatus:true,settlementStatus:true,
    amountCurrency:true,amountDecimal:true,amountRaw:true,convertedCurrency:true,convertedDecimal:true,feeCurrency:true,feeDecimal:true,feeVatCurrency:true,feeVatDecimal:true,
    withholdingTaxCurrency:true,withholdingTaxDecimal:true,netAmountCurrency:true,netAmountDecimal:true,sourceCreatedAt:true,sourcePaymentAt:true,sourceSettlementAt:true,sourceEstimatedSettlementAt:true,sourceTimezone:true}});
  let csv:string;
  try { csv=buildTransactionsCsv(rows); }
  catch(error) { if(error instanceof Error && error.message==="Invalid canonical decimal in report export.") { response.status(422).json({error:{code:"REPORT_CANONICAL_AMOUNT_INVALID",message:"Ekspor dihentikan karena ada nominal historis yang tidak valid."}}); return; } throw error; }
  response.status(200).set({"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="settle-reconciliation-'+reconciliation.id+'.csv"',"Cache-Control":"no-store"}).send(csv);
 }catch(error){next(error);}
});
