import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "../workspaces/scope.js";
import { buildMatchingResults } from "./engine.js";
export const matchingRouter=Router({mergeParams:true});
const querySchema=z.object({page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(50),
 status:z.enum(["MATCHED","UNMATCHED","DISCREPANCY","AMBIGUOUS"]).optional()});
async function authorizedReconciliation(request:any,response:any){
 const scope=getWorkspaceScope(request,response);if(!scope)return null;
 const reconciliation=await prisma.reconciliation.findFirst({where:{id:request.params.reconciliationId,workspaceId:scope.workspaceId},select:{id:true}});
 if(!reconciliation){response.status(404).json({error:{code:"RECONCILIATION_NOT_FOUND",message:"Rekonsiliasi tidak ditemukan."}});return null;}
 return reconciliation;
}
matchingRouter.post("/",async(request,response,next)=>{
 try{
  const reconciliation=await authorizedReconciliation(request,response);if(!reconciliation)return;
  const MAX_MATCHING_INPUT_ROWS = 20_000;
  const transactions=await prisma.transaction.findMany({where:{reconciliationId:reconciliation.id,importBatch:{is:{status:"COMMITTED"}},
    OR:[
      {source:"POS",transactionKind:"PAYMENT",transactionStatus:"SUCCESSFUL"},
      {source:"XENDIT",transactionKind:{in:["PAYMENT","IN_PERSON_PAYMENT"]},transactionStatus:"SUCCESSFUL"}
    ]},
   orderBy:{id:"asc"},take:MAX_MATCHING_INPUT_ROWS+1,
   select:{id:true,source:true,reference:true,transactionKind:true,transactionStatus:true,settlementStatus:true,amountCurrency:true,amountDecimal:true}});
  if(transactions.length>MAX_MATCHING_INPUT_ROWS){
   response.status(413).json({error:{code:"MATCHING_INPUT_LIMIT_EXCEEDED",message:"Matching dibatasi 20.000 transaksi eligible per rekonsiliasi. Pisahkan periode rekonsiliasi sebelum menjalankan matching."},
    data:{limit:MAX_MATCHING_INPUT_ROWS}});return;
  }
  const result=buildMatchingResults(transactions);
  if(result.posTransactionCount===0||result.xenditTransactionCount===0){
   response.status(409).json({error:{code:"MATCHING_SOURCE_MISSING",message:"Matching membutuhkan transaksi POS eligible dan Xendit eligible yang sudah dikonfirmasi."},
    data:{posTransactionCount:result.posTransactionCount,xenditTransactionCount:result.xenditTransactionCount}});return;
  }
  const now=new Date();
  const run=await prisma.$transaction(async tx=>{
   const created=await tx.matchingRun.create({data:{reconciliationId:reconciliation.id,ruleVersion:result.ruleVersion,status:"COMPLETED",
    posTransactionCount:result.posTransactionCount,xenditTransactionCount:result.xenditTransactionCount,matchedCount:result.matchedCount,
    unmatchedCount:result.unmatchedCount,discrepancyCount:result.discrepancyCount,ambiguousCount:result.ambiguousCount,startedAt:now,completedAt:now}});
   await tx.matchResult.createMany({data:result.decisions.map(item=>({reconciliationId:reconciliation.id,matchingRunId:created.id,matchingRunReconciliationId:reconciliation.id,
    posTransactionId:item.posTransactionId,xenditTransactionId:item.xenditTransactionId,status:item.status,ruleVersion:result.ruleVersion,
    evidence:item.evidence as unknown as Prisma.InputJsonValue}))});
   return created;
  });
  response.status(201).json({data:{...run,resultCount:result.decisions.length}});
 }catch(error){next(error);}
});
matchingRouter.get("/",async(request,response,next)=>{
 try{const reconciliation=await authorizedReconciliation(request,response);if(!reconciliation)return;
 const runs=await prisma.matchingRun.findMany({where:{reconciliationId:reconciliation.id},orderBy:{startedAt:"desc"},take:20});response.json({data:runs});
 }catch(error){next(error);}
});
matchingRouter.get("/:runId/results",async(request,response,next)=>{
 try{
  const reconciliation=await authorizedReconciliation(request,response);if(!reconciliation)return;
  const run=await prisma.matchingRun.findFirst({where:{id:request.params.runId,reconciliationId:reconciliation.id},select:{id:true}});
  if(!run){response.status(404).json({error:{code:"MATCHING_RUN_NOT_FOUND",message:"Matching run tidak ditemukan."}});return;}
  const parsed=querySchema.safeParse(request.query);
  if(!parsed.success){response.status(400).json({error:{code:"PAGINATION_INVALID",message:"Parameter pagination atau status tidak valid."}});return;}
  const {page,pageSize,status}=parsed.data,where={matchingRunId:run.id,...(status?{status}:{})};
  const [total,rows]=await prisma.$transaction([prisma.matchResult.count({where}),prisma.matchResult.findMany({where,
   orderBy:[{status:"asc"},{posTransactionId:"asc"},{xenditTransactionId:"asc"}],skip:(page-1)*pageSize,take:pageSize,
   select:{id:true,posTransactionId:true,xenditTransactionId:true,status:true,ruleVersion:true,evidence:true,createdAt:true}})]);
  response.json({data:rows,pagination:{page,pageSize,total,pageCount:Math.ceil(total/pageSize)}});
 }catch(error){next(error);}
});
