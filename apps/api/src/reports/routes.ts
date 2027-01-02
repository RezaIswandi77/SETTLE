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
  const totals=await prisma.$queryRawUnsafe<Array<{source:string;currency:string|null;transactionKind:string|null;transactionStatus:string|null;transactionCount:bigint;amountCount:bigint;totalAmount:string|null}>>(
   'SELECT "source"::text AS source,"amountCurrency" AS currency,"transactionKind","transactionStatus",COUNT(*)::bigint AS "transactionCount",COUNT("amountDecimal")::bigint AS "amountCount",SUM(CASE WHEN "amountDecimal" IS NOT NULL THEN CAST("amountDecimal" AS NUMERIC) END)::text AS "totalAmount" FROM "Transaction" WHERE "reconciliationId" = $1 GROUP BY "source","amountCurrency","transactionKind","transactionStatus" ORDER BY "source","amountCurrency","transactionKind","transactionStatus"',
   reconciliation.id
  );
  const [latestRun,investigations,totalTransactions]=await Promise.all([
   prisma.matchingRun.findFirst({where:{reconciliationId:reconciliation.id},orderBy:{startedAt:"desc"},select:{id:true,ruleVersion:true,startedAt:true,matchedCount:true,unmatchedCount:true,discrepancyCount:true,ambiguousCount:true}}),
   prisma.investigationCase.groupBy({by:["status"],where:{reconciliationId:reconciliation.id},_count:{_all:true}}),
   prisma.transaction.count({where:{reconciliationId:reconciliation.id}})
  ]);
  response.json({data:{totalTransactions,totals:totals.map(row=>({...row,transactionCount:Number(row.transactionCount),amountCount:Number(row.amountCount)})),latestMatchingRun:latestRun,
   investigations:investigations.map(row=>({status:row.status,count:row._count._all}))}});
 }catch(error){next(error);}
});
reportRouter.get("/transactions.csv",async(request,response,next)=>{
 try{
  const reconciliation=await authorized(request,response);if(!reconciliation)return;
  const count=await prisma.transaction.count({where:{reconciliationId:reconciliation.id}});
  if(count>MAX_REPORT_EXPORT_ROWS){response.status(413).json({error:{code:"REPORT_EXPORT_LIMIT_EXCEEDED",message:"Ekspor dibatasi 10.000 transaksi. Laporan tidak dipotong secara diam-diam."},data:{count,limit:MAX_REPORT_EXPORT_ROWS}});return;}
  const rows=await prisma.transaction.findMany({where:{reconciliationId:reconciliation.id},orderBy:{id:"asc"},take:MAX_REPORT_EXPORT_ROWS,
   select:{id:true,source:true,sourceRecordId:true,reference:true,providerTransactionId:true,providerProductId:true,transactionKind:true,transactionStatus:true,settlementStatus:true,
    amountCurrency:true,amountDecimal:true,amountRaw:true,convertedCurrency:true,convertedDecimal:true,feeCurrency:true,feeDecimal:true,feeVatCurrency:true,feeVatDecimal:true,
    withholdingTaxCurrency:true,withholdingTaxDecimal:true,netAmountCurrency:true,netAmountDecimal:true,sourceCreatedAt:true,sourcePaymentAt:true,sourceSettlementAt:true,sourceEstimatedSettlementAt:true,sourceTimezone:true}});
  const csv=buildTransactionsCsv(rows);
  response.status(200).set({"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="settle-reconciliation-'+reconciliation.id+'.csv"',"Cache-Control":"no-store"}).send(csv);
 }catch(error){next(error);}
});
