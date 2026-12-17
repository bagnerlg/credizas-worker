// Operational commitments, Guatemala calendar. No delivery or post-signature SLA.
export const DEADLINE_PHASES=[
 {id:'offer',label:'1. Aprobar solicitud y enviar cuotas',owner:'Administrador / banco',steps:['p1','quotes']},
 {id:'docs',label:'2. Enviar documentos del cliente',owner:'Vendedor / cliente',steps:['ratify','p2send']},
 {id:'bankpdf',label:'3. Respuesta bancaria y 3 PDF',owner:'Administrador / banco',steps:['p2','bank','pdf']}
];
const byStep=Object.fromEntries(DEADLINE_PHASES.flatMap(p=>p.steps.map((s,i)=>[s,{phase:p,index:i}])));
const parse=v=>v?Date.parse(v):NaN;
export function nextMorning(at){const t=parse(at);if(!Number.isFinite(t))return null;const local=new Date(t-6*3600000).toISOString().slice(0,10);return new Date(Date.parse(local+'T14:00:00Z')+86400000).toISOString();}
const h=(a,b)=>Math.round((b-a)/36000)/100;
const isDecision=r=>['p1','p2'].includes(r.procedure)&&r.status==='Atendido'&&['RECHAZADA','REQUIERE DATOS','REQUIERE INFORMACION'].includes(r.outcome);
const noteByStep={p1:'Resolver solicitud inicial',quotes:'Enviar cuotas',ratify:'Confirmar condiciones con el cliente',p2send:'Subir selfie con DPI, recibo y constancia si aplica',p2:'Revisar documentos',bank:'Registrar respuesta bancaria',pdf:'Subir los 3 PDF'};
// Input is the complete chronological sequence from diagnose(), not just the selected range.
export function deadlineRows(rows,range){
 const out=[];let group=null,previous=null;
 function emit(){if(!group)return;const {phase,parts,validStart}=group;const first=parts[0],last=parts.at(-1),info=byStep[last.procedure];const start=validStart?first.start_at:null,deadline=nextMorning(start),resolved=last.status==='Atendido'&&(info.index===phase.steps.length-1||isDecision(last));const pending=last.status==='Pendiente'||last.status==='Pendiente sin fecha';const interrupted=last.status==='Interrumpido';const complete=resolved&&!parts.some(r=>r.hours===null);const stop=resolved?last.end_at:null;const comparison=resolved?parse(stop):pending?range.cutoff:NaN;const measurable=!!deadline&&Number.isFinite(comparison)&&!parts.some(r=>r.hours===null)&&!interrupted&&(pending||complete);const late=measurable?comparison>parse(deadline):null;
  const lastObserved=last.end_at?parse(last.end_at):range.cutoff;
  if((!start||parse(start)<=range.cutoff)&&lastObserved>=range.begin){
   const adminReview=parts.filter(r=>['p1','p2','pdf'].includes(r.procedure)&&r.hours!==null).reduce((n,r)=>n+r.hours,0);
   const shared=parts.filter(r=>['quotes','bank'].includes(r.procedure)&&r.hours!==null).reduce((n,r)=>n+r.hours,0);
   out.push({case_id:first.case_id,customer:first.customer,seller:first.seller,seller_id:first.seller_id,department:first.department,phase:phase.id,label:phase.label,owner:phase.owner,start_at:start,deadline_at:deadline,end_at:stop,elapsed_hours:measurable?h(parse(start),comparison):null,delay_hours:measurable?h(parse(deadline),Math.max(parse(deadline),comparison)):null,late,open:pending,status:interrupted?'Interrumpida':!measurable?'Sin fechas suficientes':pending?(late?'Pendiente atrasada':'Pendiente a tiempo'):(late?'Respondida tarde':'Respondida a tiempo'),result:resolved?last.outcome:interrupted?last.outcome:pending?noteByStep[last.procedure]:'Falta un hito para completar la etapa',next_action:noteByStep[last.procedure],approval_at:parts.find(r=>['p1','p2'].includes(r.procedure)&&r.status==='Atendido'&&r.outcome==='APROBADA')?.end_at||null,bank_at:parts.find(r=>r.procedure==='bank'&&r.status==='Atendido')?.end_at||null,admin_hours:phase.id!=='docs'&&measurable?Math.round(adminReview*100)/100:null,shared_hours:phase.id!=='docs'&&measurable?Math.round(shared*100)/100:null});
  }group=null;
 }
 for(const r of rows){const info=byStep[r.procedure];if(!info){emit();previous=r;continue;}const last=group?.parts.at(-1);const join=group&&group.phase.id===info.phase.id&&last.status==='Atendido'&&!isDecision(last)&&byStep[last.procedure].index+1===info.index&&last.end_at&&last.end_at===r.start_at;
  if(!join){emit();const correction=r.procedure==='p2send'&&previous?.procedure==='p2'&&isDecision(previous)&&previous.outcome!=='RECHAZADA'&&previous.end_at===r.start_at;group={phase:info.phase,parts:[],validStart:info.index===0||correction};}
  group.parts.push(r);previous=r;if(r.status!=='Atendido'||info.index===info.phase.steps.length-1||isDecision(r))emit();
 }emit();return out;
}
export function summarizeDeadlines(rows){return DEADLINE_PHASES.map(p=>{const a=rows.filter(r=>r.phase===p.id);const done=a.filter(r=>!r.open&&r.late!==null),open=a.filter(r=>r.open&&r.late!==null);return {id:p.id,label:p.label,owner:p.owner,total:a.length,on_time:done.filter(r=>!r.late).length,late_done:done.filter(r=>r.late).length,pending_on_time:open.filter(r=>!r.late).length,pending_late:open.filter(r=>r.late).length,unknown:a.filter(r=>r.late===null&&r.status!=='Interrumpida').length,interrupted:a.filter(r=>r.status==='Interrumpida').length,max_delay_hours:a.some(r=>r.late)?Math.max(...a.filter(r=>r.late).map(r=>r.delay_hours)):null};});}
