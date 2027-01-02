import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "../workspaces/scope.js";
export const investigationRouter=Router({mergeParams:true});
const resolutionCodes=["DATA_ENTRY_ERROR","MISSING_PROVIDER_RECORD","DUPLICATE_SOURCE_RECORD","AMOUNT_DIFFERENCE_CONFIRMED","PROVIDER_DELAY","REFUND_OR_REVERSAL","OTHER"] as const;
const statusSchema=z.object({status:z.enum(["OPEN","UNDER_INVESTIGATION"])});
const noteSchema=z.object({note:z.string().trim().min(1).max(2000)});
const resolveSchema=z.object({resolutionCode:z.enum(resolutionCodes),note:z.string().trim().min(10).max(2000)});
async function context(request:any,response:any){
 const scope=getWorkspaceScope(request,response);if(!scope)return null;
 const reconciliation=await prisma.reconciliation.findFirst({where:{id:request.params.reconciliationId,workspaceId:scope.workspaceId},select:{id:true}});
 if(!reconciliation){response.status(404).json({error:{code:"RECONCILIATION_NOT_FOUND",message:"Rekonsiliasi tidak ditemukan."}});return null;}
 return {scope,reconciliation};
}
function error(response:any,status:number,code:string,message:string){response.status(status).json({error:{code,message}});}
investigationRouter.post("/",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const body=z.object({matchResultId:z.string().min(1)}).safeParse(request.body);
  if(!body.success){error(response,400,"INVESTIGATION_INPUT_INVALID","matchResultId wajib diisi.");return;}
  const match=await prisma.matchResult.findFirst({where:{id:body.data.matchResultId,reconciliationId:ctx.reconciliation.id},select:{id:true,status:true,matchingRunId:true}});
  if(!match){error(response,404,"MATCH_RESULT_NOT_FOUND","Hasil matching tidak ditemukan.");return;}
  if(match.status==="MATCHED"){error(response,409,"MATCHED_RESULT_NOT_INVESTIGATABLE","Hasil MATCHED tidak memerlukan investigasi.");return;}
  const created=await prisma.$transaction(async tx=>{
   const item=await tx.investigationCase.create({data:{reconciliationId:ctx.reconciliation.id,matchResultId:match.id},
    select:{id:true,reconciliationId:true,matchResultId:true,status:true,createdAt:true}});
   await tx.investigationEvent.create({data:{investigationCaseId:item.id,actorUserId:ctx.scope.userId,eventType:"CREATED",toStatus:"OPEN",
    metadata:{matchStatus:match.status,matchingRunId:match.matchingRunId} as Prisma.InputJsonValue}});
   return item;
  });
  response.status(201).json({data:created});
 }catch(e){if(typeof e==="object"&&e!==null&&"code" in e&&(e as {code:string}).code==="P2002"){error(response,409,"INVESTIGATION_ALREADY_EXISTS","Kasus investigasi untuk hasil matching ini sudah ada.");return;}next(e);}
});
investigationRouter.get("/",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const parsed=z.object({status:z.enum(["OPEN","UNDER_INVESTIGATION","RESOLVED"]).optional(),page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(50)}).safeParse(request.query);
  if(!parsed.success){error(response,400,"INVESTIGATION_QUERY_INVALID","Filter atau pagination tidak valid.");return;}
  const {status,page,pageSize}=parsed.data,where={reconciliationId:ctx.reconciliation.id,...(status?{status}:{})};
  const [total,data]=await prisma.$transaction([prisma.investigationCase.count({where}),prisma.investigationCase.findMany({where,orderBy:{createdAt:"desc"},skip:(page-1)*pageSize,take:pageSize,
   select:{id:true,matchResultId:true,status:true,resolutionCode:true,resolutionNote:true,resolvedAt:true,createdAt:true,updatedAt:true}})]);
  response.json({data,pagination:{page,pageSize,total,pageCount:Math.ceil(total/pageSize)}});
 }catch(e){next(e);}
});
investigationRouter.get("/:caseId",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const item=await prisma.investigationCase.findFirst({where:{id:request.params.caseId,reconciliationId:ctx.reconciliation.id},
   include:{events:{orderBy:[{createdAt:"asc"},{id:"asc"}],include:{actor:{select:{id:true,email:true}}},},matchResult:{select:{status:true,ruleVersion:true,evidence:true,posTransactionId:true,xenditTransactionId:true}}}});
  if(!item){error(response,404,"INVESTIGATION_NOT_FOUND","Kasus investigasi tidak ditemukan.");return;}
  response.json({data:item});
 }catch(e){next(e);}
});
investigationRouter.post("/:caseId/notes",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const body=noteSchema.safeParse(request.body);if(!body.success){error(response,400,"INVESTIGATION_NOTE_INVALID","Catatan harus berisi 1–2.000 karakter.");return;}
  const item=await prisma.investigationCase.findFirst({where:{id:request.params.caseId,reconciliationId:ctx.reconciliation.id},select:{id:true,status:true}});
  if(!item){error(response,404,"INVESTIGATION_NOT_FOUND","Kasus investigasi tidak ditemukan.");return;}
  if(item.status==="RESOLVED"){error(response,409,"INVESTIGATION_ALREADY_RESOLVED","Kasus yang sudah diselesaikan tidak menerima catatan baru.");return;}
  const event=await prisma.investigationEvent.create({data:{investigationCaseId:item.id,actorUserId:ctx.scope.userId,eventType:"NOTE_ADDED",note:body.data.note}});
  response.status(201).json({data:event});
 }catch(e){next(e);}
});
investigationRouter.patch("/:caseId/status",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const body=statusSchema.safeParse(request.body);if(!body.success){error(response,400,"INVESTIGATION_STATUS_INVALID","Status hanya dapat diubah ke OPEN atau UNDER_INVESTIGATION.");return;}
  const item=await prisma.investigationCase.findFirst({where:{id:request.params.caseId,reconciliationId:ctx.reconciliation.id},select:{id:true,status:true}});
  if(!item){error(response,404,"INVESTIGATION_NOT_FOUND","Kasus investigasi tidak ditemukan.");return;}
  if(item.status==="RESOLVED"){error(response,409,"INVESTIGATION_ALREADY_RESOLVED","Kasus yang sudah resolved tidak dapat diubah.");return;}
  if(item.status===body.data.status){response.json({data:item,replayed:true});return;}
  const updated=await prisma.$transaction(async tx=>{
   const changed=await tx.investigationCase.updateMany({where:{id:item.id,status:item.status},data:{status:body.data.status}});
   if(changed.count!==1)throw Object.assign(new Error("Status investigasi berubah secara bersamaan."),{code:"INVESTIGATION_CONFLICT"});
   const result=await tx.investigationCase.findUniqueOrThrow({where:{id:item.id}});
   await tx.investigationEvent.create({data:{investigationCaseId:item.id,actorUserId:ctx.scope.userId,eventType:"STATUS_CHANGED",fromStatus:item.status,toStatus:body.data.status}});
   return result;
  });
  response.json({data:updated});
 }catch(e){if(typeof e==="object"&&e!==null&&"code" in e&&(e as {code:string}).code==="INVESTIGATION_CONFLICT"){error(response,409,"INVESTIGATION_CONFLICT","Status berubah secara bersamaan. Muat ulang kasus.");return;}next(e);}
});
investigationRouter.post("/:caseId/resolve",async(request,response,next)=>{
 try{
  const ctx=await context(request,response);if(!ctx)return;
  const body=resolveSchema.safeParse(request.body);if(!body.success){error(response,400,"RESOLUTION_INVALID","Resolution code dan penjelasan 10–2.000 karakter wajib diisi.");return;}
  const item=await prisma.investigationCase.findFirst({where:{id:request.params.caseId,reconciliationId:ctx.reconciliation.id},select:{id:true,status:true}});
  if(!item){error(response,404,"INVESTIGATION_NOT_FOUND","Kasus investigasi tidak ditemukan.");return;}
  if(item.status==="RESOLVED"){error(response,409,"INVESTIGATION_ALREADY_RESOLVED","Kasus sudah diselesaikan.");return;}
  const now=new Date();
  const updated=await prisma.$transaction(async tx=>{
   const changed=await tx.investigationCase.updateMany({where:{id:item.id,status:item.status},data:{status:"RESOLVED",resolutionCode:body.data.resolutionCode,resolutionNote:body.data.note,resolvedAt:now,resolvedByUserId:ctx.scope.userId}});
   if(changed.count!==1)throw Object.assign(new Error("Status investigasi berubah secara bersamaan."),{code:"INVESTIGATION_CONFLICT"});
   const result=await tx.investigationCase.findUniqueOrThrow({where:{id:item.id}});
   await tx.investigationEvent.create({data:{investigationCaseId:item.id,actorUserId:ctx.scope.userId,eventType:"RESOLVED",fromStatus:item.status,toStatus:"RESOLVED",note:body.data.note,resolutionCode:body.data.resolutionCode}});
   return result;
  });
  response.json({data:updated});
 }catch(e){if(typeof e==="object"&&e!==null&&"code" in e&&(e as {code:string}).code==="INVESTIGATION_CONFLICT"){error(response,409,"INVESTIGATION_CONFLICT","Status berubah secara bersamaan. Muat ulang kasus.");return;}next(e);}
});
