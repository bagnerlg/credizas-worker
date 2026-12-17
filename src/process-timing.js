// V23.21: read-only diagnosis of elapsed waiting time, not employee working hours.
import {deadlineRows,summarizeDeadlines} from './process-deadlines.js';
import {localDateKey} from './credit-analytics.js';
export const PROCEDURES = [
 ['p1','Revisión de Precalificación','Administrador'],
 ['p1fix','Corrección de Precalificación','Vendedor / cliente'],
 ['quotes','Gestión y envío de cuotas','Administrador / banco'],
 ['ratify','Ratificación de cuotas','Vendedor / cliente'],
 ['p2send','Entrega de Formalización','Vendedor / cliente'],
 ['p2','Revisión de Formalización','Administrador'],
 ['bank','Gestión y registro de respuesta bancaria','Administrador / banco'],
 ['pdf','Carga de los tres PDF de firma','Administrador'],
 ['evidence','Firma y carga de evidencia','Vendedor / cliente'],
 ['final','Revisión de evidencia y cierre','Administrador']
].map(([id,label,owner])=>({id,label,owner}));
const spec=Object.fromEntries(PROCEDURES.map(p=>[p.id,p]));
const ms=x=>typeof x==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/i.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const iso=x=>x===null?null:new Date(x).toISOString();
const hours=(a,b)=>Math.round((b-a)/36000)/100;
const dayValid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
export function timingRange({from,to,target_hours=24,seller_id=''},now=new Date()){
 const today=localDateKey(now);from=from||today.slice(0,7)+'-01';to=to||today;
 if(!dayValid(from)||!dayValid(to)||from>to||from>today)throw Error('Rango de fechas inválido.');
 const target=Number(target_hours);if(!Number.isFinite(target)||target<1||target>720)throw Error('La referencia debe estar entre 1 y 720 horas.');
 return {from,to,seller_id:String(seller_id),target_hours:target,begin:Date.parse(from+'T00:00:00-06:00'),cutoff:Math.min(now.valueOf(),Date.parse(to+'T23:59:59.999-06:00'))};
}
const kind={STAGE1_SUBIDA:'p1send',STAGE1_REINGRESADO:'p1send',ADMIN_CREATE_STAGE1:'p1send',STAGE3_OFERTA_RETOMADA:'restart',ADMIN_CONTROL_PRECALIFICACION:'p1decision',STAGE3_CUOTAS_ENVIADAS:'quotes',STAGE3_RATIFICADO:'ratify',STAGE2_SUBIDA:'p2send',STAGE2_REINGRESADO:'p2send',ADMIN_CREATE_STAGE2:'p2send',ADMIN_CONTROL_FORMALIZACION:'p2decision',STAGE3_BANCO_APROBADO:'bank',STAGE3_BANCO_APROBADO_OCR:'bank',STAGE3_DOCUMENTOS_LISTOS:'pdf',STAGE3_EVIDENCIA_FINAL:'evidence',STAGE3_FINALIZADO:'final',STAGE3_RECHAZADO_CLIENTE:'reject',CUOTAS_REQUIEREN_ACTUALIZACION_POR_CORRECCION_P1:'resetquotes'};
function timeline(r){
 const h=Array.isArray(r.history)?r.history:[],events=[];let invalid=0;
 function add(k,at,state,source,from,event){const t=ms(at);if(t===null){invalid++;return;}events.push({k,t,state,source,from,event,order:events.length});}
 for(const e of h){if(kind[e?.event])add(kind[e.event],e.at,e.to_state,'Bitácora',e.from_state,e.event);}
 // Prefer recorded events. Use explicit stage timestamps only when no event represents that action.
 const s=r.stage3||{};
 function fallback(k,at){if(at==null||at==='')return;const t=ms(at);if(t===null){invalid++;return;}if(!events.some(e=>e.k===k&&Math.abs(e.t-t)<5000))add(k,at,null,'Fecha de etapa');}
 if(!events.some(e=>e.k==='p1send')&&!h.some(e=>e.event==='ADMIN_EDIT_STAGE1'))fallback('p1send',r.stage1?.submitted_at);
 if(!events.some(e=>e.k==='p2send')&&!h.some(e=>e.event==='ADMIN_EDIT_STAGE2'))fallback('p2send',r.stage2?.submitted_at);
 fallback('quotes',s.quotes?.sent_at);fallback('ratify',s.seller_ratification?.confirmed_at);fallback('bank',s.bank_approval?.recorded_at);fallback('pdf',s.documents_ready_at);fallback('evidence',s.delivery?.delivered_at);fallback('final',s.finalized_at);fallback('reject',s.client_rejection?.rejected_at);
 for(const old of Array.isArray(s.offer_resumptions)?s.offer_resumptions:[]){fallback('quotes',old?.previous_quotes?.sent_at);fallback('reject',old?.previous_rejection?.rejected_at);fallback('restart',old?.resumed_at);}
 events.sort((a,b)=>a.t-b.t||a.order-b.order);
 return {events,invalid,truncated:h.length>=80};
}
function currentProcedure(r,pending){
 const s=r.stage3||{},p1=r.stage1?.control?.estado|| (r.proceso==='PRECALIFICACION'?r.estado:'');
 const p2=r.stage2?.control?.estado||r.formalizacion_control?.estado;
 if(pending?.role==='CERRADO'||p1==='RECHAZADA'||p2==='RECHAZADA'||['CREDITO FINALIZADO CON EXITO','CREDITO NO ACEPTADO POR CLIENTE'].includes(s.status))return null;
 if(['SUBIDA','REINGRESADO','EN REVISION'].includes(p1))return 'p1';
 if(['REQUIERE DATOS','REQUIERE INFORMACION'].includes(p1))return 'p1fix';
 if(p1!=='APROBADA')return null;
 if(!s.quotes?.options?.length)return 'quotes';
 if(s.status==='CLIENTE NO ENVIA DATOS')return 'p2send';
 if(!s.seller_ratification?.confirmed)return 'ratify';
 if(!r.stage2||['REQUIERE DATOS','REQUIERE INFORMACION'].includes(p2))return 'p2send';
 if(p2!=='APROBADA')return 'p2';
 if(!s.bank_approval)return 'bank';
 if((r.stage3_documents?.approval_pdfs||[]).length<3)return 'pdf';
 if(!s.delivery)return 'evidence';return 'final';
}
function diagnose(r,range,now,pending){
 const {events,invalid,truncated}=timeline(r),rows=[],unknown=[];let active=null,p1=null,p2=null,hasQuotes=false,ratified=false,hasP2=false,bank=false,pdfs=false,evidence=false,closed=false;
 const base={case_id:String(r.id||''),seller_id:String(r.vendedor_id||''),seller:String(r.vendedor||''),customer:String(r.stage1?.data?.datos_basicos?.nombre_completo||''),department:String(r.stage1?.data?.informacion_complementaria?.departamento||'')};
 const inRange=(a,b)=>a<=range.cutoff&&b>=range.begin;
 function row(id,start,end,status,outcome,source){if(start!==null&&!inRange(start,end??range.cutoff))return;if(start===null&&(end===null||!inRange(end,end)))return;const duration=start===null||end===null?null:hours(start,end);rows.push({...base,procedure:id,label:spec[id].label,owner:spec[id].owner,start_at:iso(start),end_at:status==='Pendiente'?null:iso(end),hours:duration,status,outcome,source,over_target:duration===null?null:(end-start)/3600000>range.target_hours});}
 function unknownEnd(id,e,outcome){row(id,null,e.t,'Sin fecha suficiente',outcome,e.source);}
 function finish(id,e,outcome){if(active?.id===id){row(id,active.t,e.t,'Atendido',outcome,active.source+' / '+e.source);active=null;return true;}return false;}
 function interrupt(e,why){if(active){row(active.id,active.t,e.t,'Interrumpido',why,active.source+' / '+e.source);active=null;}}
 function start(id,e){if(active?.id===id)return;interrupt(e,'Cambio de etapa sin resolución registrada');active={id,t:e.t,source:e.source};}
 function nextAfterP1(e){if(!hasQuotes)start('quotes',e);else if(!ratified)start('ratify',e);else if(!hasP2||['REQUIERE DATOS','REQUIERE INFORMACION'].includes(p2))start('p2send',e);else if(p2!=='APROBADA')start('p2',e);else if(!bank)start('bank',e);else if(!pdfs)start('pdf',e);else if(!evidence)start('evidence',e);else start('final',e);}
 for(const e of events){if(e.t>range.cutoff)break;
  switch(e.k){
   case 'p1send':case 'restart':
    if(e.k==='restart'){interrupt(e,'Oferta retomada');hasQuotes=ratified=hasP2=bank=pdfs=evidence=false;p2=null;}
    finish('p1fix',e,'Corrección reenviada');if(e.event==='STAGE1_REINGRESADO'&&active?.id==='p1')interrupt(e,'Reingreso sin devolución fechada');if(active?.id!=='p1'){interrupt(e,'Nueva revisión de Precalificación');start('p1',e);}p1='SUBIDA';closed=false;break;
   case 'p1decision':{
    const st=e.state;if(!st)break;
    if(st===p1&&active?.id!=='p1')break;
    if(['SUBIDA','REINGRESADO','EN REVISION'].includes(st)){p1=st;break;}
    const was=p1;p1=st;
    if(['APROBADA','RECHAZADA','REQUIERE DATOS','REQUIERE INFORMACION'].includes(st)){
     if(!finish('p1',e,st)&&was!== 'APROBADA'&&was!==st)unknownEnd('p1',e,st);
     if(st==='APROBADA'){closed=false;if(was!== 'APROBADA'||!active)nextAfterP1(e);}
     else{interrupt(e,st==='RECHAZADA'?'Rechazo administrativo':'Devuelto al vendedor para corregir Precalificación');if(st!=='RECHAZADA'&&p2==='APROBADA')p2='SUBIDA';closed=st==='RECHAZADA';if(!closed)start('p1fix',e);}
    }break;}
   case 'resetquotes':hasQuotes=ratified=bank=pdfs=evidence=false;if(hasP2)p2='REQUIERE DATOS';break;
   case 'quotes':if(!finish('quotes',e,'Cuotas enviadas')&&!hasQuotes)unknownEnd('quotes',e,'Cuotas enviadas');interrupt(e,'Nuevas condiciones');hasQuotes=true;ratified=hasP2=bank=pdfs=evidence=false;p2=null;p1='APROBADA';closed=false;start('ratify',e);break;
   case 'ratify':if(!finish('ratify',e,'Cuotas ratificadas')&&!ratified)unknownEnd('ratify',e,'Cuotas ratificadas');if(!ratified){ratified=true;hasQuotes=true;start('p2send',e);}break;
   case 'p2send':if(e.event==='STAGE2_REINGRESADO'&&active?.id==='p2')interrupt(e,'Reingreso sin devolución fechada');if(!finish('p2send',e,'Formalización enviada')&&!hasP2)unknownEnd('p2send',e,'Formalización enviada');hasP2=true;p2='SUBIDA';closed=false;if(p1==='APROBADA'||p1===null){p1='APROBADA';start('p2',e);}break;
   case 'p2decision':{
    const st=e.state;if(!st)break;if(st===p2&&active?.id!=='p2')break;
    if(['SUBIDA','REINGRESADO','EN REVISION'].includes(st)){p2=st;break;}
    const was=p2;p2=st;
    if(['APROBADA','RECHAZADA','REQUIERE DATOS','REQUIERE INFORMACION'].includes(st)){
     if(!finish('p2',e,st)&&was!==st)unknownEnd('p2',e,st);
     if(st==='APROBADA'){closed=false;if(!bank)start('bank',e);}
     else{interrupt(e,st);if(st==='RECHAZADA')closed=true;else start('p2send',e);}
    }break;}
   case 'bank':if(!finish('bank',e,'Respuesta registrada')&&!bank)unknownEnd('bank',e,'Respuesta registrada');if(!bank){bank=true;start('pdf',e);}break;
   case 'pdf':if(!finish('pdf',e,'Tres PDF cargados')&&!pdfs)unknownEnd('pdf',e,'Tres PDF cargados');if(!pdfs){pdfs=true;start('evidence',e);}break;
   case 'evidence':if(!finish('evidence',e,'Evidencia enviada')&&!evidence)unknownEnd('evidence',e,'Evidencia enviada');if(!evidence){evidence=true;start('final',e);}break;
   case 'final':if(!finish('final',e,'Crédito finalizado')&&!closed)unknownEnd('final',e,'Crédito finalizado');interrupt(e,'Cierre registrado');closed=true;break;
   case 'reject':interrupt(e,'Cliente rechazó condiciones');closed=true;break;
  }
 }
 // Do not report an invented backlog if current persisted state contradicts the available history.
 // Historical snapshots are reconstructed, and explicitly labelled as such.
 const isCurrent=range.cutoff===now.valueOf();const expected=isCurrent?currentProcedure(r,pending):null;
 if(active&&!closed){if(isCurrent&&active.id!==expected){if(inRange(active.t,range.cutoff))rows.push({...base,procedure:active.id,label:spec[active.id].label,owner:spec[active.id].owner,start_at:iso(active.t),end_at:null,hours:null,status:'Sin fecha suficiente',outcome:'Historial no coincide con estado vigente',source:active.source,over_target:null});}
 else if(inRange(active.t,range.cutoff))rows.push({...base,procedure:active.id,label:spec[active.id].label,owner:spec[active.id].owner,start_at:iso(active.t),end_at:null,hours:hours(active.t,range.cutoff),status:'Pendiente',outcome:'En espera al corte',source:active.source,over_target:(range.cutoff-active.t)/3600000>range.target_hours});}
 if(isCurrent&&expected&&(!active||active.id!==expected||closed))rows.push({...base,procedure:expected,label:spec[expected].label,owner:spec[expected].owner,start_at:null,end_at:null,hours:null,status:'Pendiente sin fecha',outcome:'Estado vigente sin inicio verificable',source:'Estado vigente',over_target:null});
 const missingMilestones=[];
 if(r.stage1?.control?.estado==='APROBADA'&&!events.some(e=>e.k==='p1decision'&&e.state==='APROBADA'))missingMilestones.push('p1');
 if(r.stage2?.control?.estado==='APROBADA'&&!events.some(e=>e.k==='p2decision'&&e.state==='APROBADA'))missingMilestones.push('p2');
 if(r.stage3?.status==='CREDITO FINALIZADO CON EXITO'&&!events.some(e=>e.k==='final'))missingMilestones.push('final');
 return {rows,invalid,truncated,missingMilestones};
}
export function buildProcessTiming(records,params={},now=new Date(),pendingFor=()=>null){
 const range=timingRange(params,now),rows=[],slaRows=[];let scanned=0,truncated=0,invalid=0,missingMilestones=0;
 for(const r of records){if(range.seller_id&&String(r.vendedor_id||'')!==range.seller_id)continue;scanned++;const d=diagnose(r,{...range,begin:-Infinity},now,pendingFor(r));// When the seller flags missing documents before ratification, the current step changes
 // inside the same seller commitment. Its known start remains the offer date, not the flag date.
 let slaInput=d.rows;
 if(range.cutoff===now.valueOf()&&r.stage3?.status==='CLIENTE NO ENVIA DATOS'){
  const a=d.rows.find(x=>x.procedure==='ratify'&&x.start_at&&x.status==='Sin fecha suficiente'&&x.outcome==='Historial no coincide con estado vigente');
  const b=d.rows.find(x=>x.procedure==='p2send'&&x.status==='Pendiente sin fecha');
  if(a&&b)slaInput=d.rows.filter(x=>x!==b).map(x=>x===a?{...x,status:'Pendiente',hours:hours(Date.parse(x.start_at),range.cutoff),outcome:'En espera de documentos al corte'}:x);
 }
 slaRows.push(...deadlineRows(slaInput,range));rows.push(...d.rows.filter(x=>x.start_at?Date.parse(x.start_at)<=range.cutoff&&(x.end_at?Date.parse(x.end_at):range.cutoff)>=range.begin:x.end_at?Date.parse(x.end_at)>=range.begin:true));invalid+=d.invalid;truncated+=Number(d.truncated);missingMilestones+=d.missingMilestones.length;}
 const summary=PROCEDURES.map(p=>{const all=rows.filter(r=>r.procedure===p.id),done=all.filter(r=>r.status==='Atendido'&&r.hours!==null),open=all.filter(r=>r.status==='Pendiente'),unknown=all.filter(r=>['Sin fecha suficiente','Pendiente sin fecha'].includes(r.status));const values=done.map(r=>r.hours).sort((a,b)=>a-b);const avg=values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length*100)/100:null;return {...p,completed:done.length,pending:open.length,pending_unknown:all.filter(r=>r.status==='Pendiente sin fecha').length,unknown:unknown.length,interrupted:all.filter(r=>r.status==='Interrumpido').length,average_hours:avg,p90_hours:values.length?values[Math.ceil(values.length*.9)-1]:null,max_hours:values.length?values.at(-1):null,pending_max_hours:open.length?open.reduce((n,r)=>Math.max(n,r.hours),0):null,completed_over:done.filter(r=>r.over_target).length,pending_over:open.filter(r=>r.over_target).length};});
 rows.sort((a,b)=>Number(b.status==='Pendiente')-Number(a.status==='Pendiente')||(b.hours??-1)-(a.hours??-1)||a.case_id.localeCompare(b.case_id));
 return {ok:true,from:range.from,to:range.to,seller_id:range.seller_id,target_hours:range.target_hours,as_of:iso(range.cutoff),timezone:'America/Guatemala',records_scanned:scanned,quality:{truncated_histories:truncated,invalid_timestamps:invalid,undated_current_milestones:missingMilestones,unknown_intervals:rows.filter(r=>r.hours===null).length,historical_reconstruction:range.cutoff!==now.valueOf()},summary,rows,sla:{rule:"next_day_08_gt",rows:slaRows.sort((a,b)=>Number(b.open&&b.late)-Number(a.open&&a.late)||Number(b.late)-Number(a.late)||(b.delay_hours??-1)-(a.delay_hours??-1)||a.case_id.localeCompare(b.case_id)),summary:summarizeDeadlines(slaRows)}};
}
