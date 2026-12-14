// V23.20: lectura gerencial. Nunca retorna expedientes, documentos ni texto libre de historial.
import {localDateKey,normalizedDepartment,rejectionState,metricEvents,submissionInfo,computedCohort} from './credit-analytics.js';
const TTL=120000, PARTIAL_TTL=15000, MAX_CASES=1000, BATCH=25, MAX_SELLERS=100, MAX_DAYS=366;
const snapshots=new WeakMap();
export const METRICS=['ingresadas','precalificacion_aprobada','precalificacion_rechazada','formalizacion_rechazada','rechazo_administrativo','cliente_rechaza','rechazadas_total','cuotas_enviadas','cliente_acepta','formalizacion_enviada','formalizacion_aprobada','banco_registrado','banco_aprobado','banco_aprobado_indeterminado','finalizados','solicitudes_retomadas','oferta_retomada','contacto_retomado','documentos_retomados','cliente_no_responde','cliente_no_envia_datos'];
const AMOUNTS={monto_solicitado:'ingresadas',monto_rechazado:'rechazadas_total',monto_autorizado:'banco_registrado',monto_autorizado_finalizado:'finalizados'};
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
// Allow-list of dimension types. No raw record, customer name, notes, addresses, auth number or arbitrary metadata.
const name=v=>{const s=String(v??'').trim().replace(/\s+/g,' ');return s.length<=120&&/^[\p{L}\p{M} .’'\-]+$/u.test(s)&&s?s:null};
const sid=v=>{const s=String(v??'');return /^[A-Za-z0-9_-]{1,128}$/.test(s)&&!/^\d{8,}$/.test(s)?s:null};
function cents(v){if(v==null||typeof v==='boolean'||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null}
function state(kv){let s=snapshots.get(kv);if(!s){s={epoch:0,snapshot:null};snapshots.set(kv,s)}return s}
export function invalidateZasControlSnapshot(kv){if(!kv)return;const s=snapshots.get(kv);if(s){s.epoch++;s.snapshot=null}}
function dim(r){const c=r?.stage1?.data?.informacion_complementaria||{};return {seller_id:sid(r?.vendedor_id),seller_name:name(r?.vendedor),department:name(normalizedDepartment(r))==='SIN DEPARTAMENTO'?null:name(normalizedDepartment(r)),municipality:name(norm(c.municipio)),kiosk_id:null,zascrm_seller_id:null,zasconnect_seller_id:null}}
const stateMetric=(r)=>{const s=rejectionState(r),done=r?.stage3?.status==='CREDITO FINALIZADO CON EXITO';return {p1:!done&&s.p1,p2:!done&&s.p2,client:!done&&s.client,done}};
function project(r){
 const dimensions=dim(r), submission=submissionInfo(r), events=new Map(), undated=new Set(), historical=Array.isArray(r.history)?r.history:[];
 const bank=cents(r?.stage3?.bank_approval?.approved_amount), rawRequested=cents(r?.stage1?.data?.solicitud?.monto_total_solicitado), requested=rawRequested>0?rawRequested:null, current=stateMetric(r), c=computedCohort(r);
 const add=(metric,at,estimated=false)=>{if(!METRICS.includes(metric))return;const date=localDateKey(at);if(!date){undated.add(metric);return}const key=metric+'|'+date,old=events.get(key);if(!old||old.estimated&&!estimated)events.set(key,{metric,date,estimated:Boolean(estimated)});};
 const has=metric=>[...events.values()].some(e=>e.metric===metric);
 for(const e of metricEvents(r))if(e.metric!=='ingresadas')add(e.metric,e.at,e.estimated);
 const start=localDateKey(submission.date)||null;
 if(r.stage1)add('ingresadas',submission.date,['legacy_created_at','correction_only'].includes(submission.source));
 for(const h of historical){const e=h?.event;
  const m={STAGE3_OFERTA_RETOMADA:'oferta_retomada',STAGE3_CONTACTO_RETOMADO:'contacto_retomado',STAGE2_DOCUMENTOS_RETOMADOS:'documentos_retomados',ADMIN_CREATE_STAGE2:'formalizacion_enviada',ADMIN_EDIT_STAGE2:'formalizacion_enviada',STAGE3_CUOTAS_FECHA:'cuotas_enviadas',STAGE1_SUBIDA:'ingresadas',ADMIN_CONTROL_PRECALIFICACION:h?.to_state==='APROBADA'?'precalificacion_aprobada':null,ADMIN_CONTROL_FORMALIZACION:h?.to_state==='APROBADA'?'formalizacion_aprobada':null}[e];
  if(m&&m!=='ingresadas')add(m,h.at);
  if(e==='STAGE3_RECHAZADO_CLIENTE'||(e==='ADMIN_CONTROL_PRECALIFICACION'||e==='ADMIN_CONTROL_FORMALIZACION')&&h?.to_state==='RECHAZADA'){
   const m=e==='STAGE3_RECHAZADO_CLIENTE'?'cliente_rechaza':e==='ADMIN_CONTROL_PRECALIFICACION'?'precalificacion_rechazada':'formalizacion_rechazada';add(m,h.at);add('rechazadas_total',h.at);if(m!=='cliente_rechaza')add('rechazo_administrativo',h.at);
  }
  const simple={STAGE3_RATIFICADO:'cliente_acepta',STAGE3_CUOTAS_ENVIADAS:'cuotas_enviadas',STAGE2_SUBIDA:'formalizacion_enviada',STAGE2_REINGRESADO:'formalizacion_enviada',STAGE3_BANCO_APROBADO:'banco_registrado',STAGE3_BANCO_APROBADO_OCR:'banco_registrado',STAGE3_CLIENTE_NO_CONTESTA:'cliente_no_responde',STAGE2_CLIENTE_NO_ENVIA_DATOS:'cliente_no_envia_datos'}[e];if(simple)add(simple,h.at);
 }
 for(const old of r?.stage3?.offer_resumptions||[])add('oferta_retomada',old?.resumed_at);
 for(const old of r?.stage3?.prequalification_revisions||[]){if(old?.previous_quotes)add('cuotas_enviadas',old.previous_quotes.sent_at);if(old?.previous_ratification?.confirmed)add('cliente_acepta',old.previous_ratification.confirmed_at)}
 // When a legacy record proves a milestone but no date survived, count it in cohorts only.
 const evidence={precalificacion_aprobada:c.aprobadas,cuotas_enviadas:c.con_oferta,cliente_acepta:c.aceptadas,formalizacion_enviada:c.formalizadas,formalizacion_aprobada:r?.stage2?.control?.estado==='APROBADA'||r?.formalizacion_control?.estado==='APROBADA'||Boolean(r?.stage3?.bank_approval),banco_registrado:Boolean(r?.stage3?.bank_approval),finalizados:current.done,precalificacion_rechazada:current.p1,formalizacion_rechazada:current.p2,cliente_rechaza:current.client,cliente_no_responde:r?.stage3?.status==='CLIENTE NO CONTESTA',cliente_no_envia_datos:r?.stage3?.status==='CLIENTE NO ENVIA DATOS',oferta_retomada:r?.stage3?.status==='SOLICITUD RETOMADA'};
 for(const [m,yes] of Object.entries(evidence))if(yes&&!has(m))undated.add(m);
 const bankDates=[...events.values()].filter(e=>e.metric==='banco_registrado');
 const currentBankDate=localDateKey(r?.stage3?.bank_approval?.recorded_at);
 for(const e of [...events.values()]){
  if(['oferta_retomada','contacto_retomado','documentos_retomados'].includes(e.metric)){const key='solicitudes_retomadas|'+e.date;events.set(key,{metric:'solicitudes_retomadas',date:e.date,estimated:false})}
  if(e.metric==='banco_registrado'){
   // A later bank record cannot prove the outcome of an earlier registration.
   const linked=Boolean(currentBankDate&&currentBankDate===e.date)||(!currentBankDate&&bankDates.length===1&&Boolean(r?.stage3?.bank_approval));
   const metric=linked&&bank!==null?(bank>0?'banco_aprobado':null):'banco_aprobado_indeterminado';
   if(metric)events.set(metric+'|'+e.date,{...e,metric});
  }
 }
 if(undated.has('banco_registrado')){if(bank>0)undated.add('banco_aprobado');else if(bank===null)undated.add('banco_aprobado_indeterminado');}
 if(['precalificacion_rechazada','formalizacion_rechazada','cliente_rechaza'].some(m=>undated.has(m)))undated.add('rechazadas_total');
 if(['precalificacion_rechazada','formalizacion_rechazada'].some(m=>undated.has(m)))undated.add('rechazo_administrativo');
 if(['oferta_retomada','contacto_retomado','documentos_retomados'].some(m=>undated.has(m)))undated.add('solicitudes_retomadas');
 const ever=new Set([...events.values()].map(e=>e.metric));for(const m of undated)ever.add(m);
 const everRejected=ever.has('rechazadas_total');
 // Cohort approval is based on the current bank record, not a different historical event.
 ever.delete('banco_aprobado');ever.delete('banco_aprobado_indeterminado');if(ever.has('banco_registrado')){if(bank>0)ever.add('banco_aprobado');else if(bank===null)ever.add('banco_aprobado_indeterminado');}
 for(const m of ['precalificacion_rechazada','formalizacion_rechazada','rechazo_administrativo','cliente_rechaza','rechazadas_total'])ever.delete(m);
 if(current.p1)ever.add('precalificacion_rechazada');if(current.p2)ever.add('formalizacion_rechazada');if(current.client)ever.add('cliente_rechaza');if(current.p1||current.p2)ever.add('rechazo_administrativo');if(current.p1||current.p2||current.client)ever.add('rechazadas_total');
 if(r.stage1)ever.add('ingresadas');if(!current.done)ever.delete('finalizados');
 return {dimensions,start,submission_source:submission.source,events:[...events.values()],undated:[...undated],cohort:[...ever],everRejected,requested,bank,history_at_limit:historical.length>=80};
}
function validDay(s){return /^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s}
async function readBatch(kv,keys){const raw=await kv.get(keys,{type:'json'});if(!(raw instanceof Map))throw Error('bulk unavailable');return keys.map(k=>raw.get(k)??null)}
async function scan(kv,s){const epoch=s.epoch,started=new Date().toISOString(),records=[],sellers=[],seen=new Set();let missing=0,listed=0,cursor,complete=true,ops=0,reason=null,catalogComplete=true;
 try{do{if(ops>=42){complete=false;reason="scan_budget";break}ops++;const p=await kv.list({prefix:'case:',limit:Math.min(1000,MAX_CASES-listed),...(cursor?{cursor}:{})});if(!Array.isArray(p.keys))throw Error('list');const keys=p.keys.map(k=>k.name).filter(k=>typeof k==='string'&&k.startsWith('case:')&&!seen.has(k));for(const k of keys)seen.add(k);listed+=keys.length;
  for(let i=0;i<keys.length;i+=BATCH){const batch=keys.slice(i,i+BATCH);if(ops>=42){complete=false;reason="scan_budget";break}ops++;let values;try{values=await readBatch(kv,batch)}catch{missing+=batch.length;complete=false;reason='kv_read_failed';break}for(let j=0;j<values.length;j++){const r=values[j];if(!r||typeof r!=='object'||Array.isArray(r)||r.id!==batch[j].slice(5)){missing++;complete=false;reason='missing_or_invalid_records';continue}try{records.push(project(r))}catch{missing++;complete=false;reason='invalid_record'}}}if(reason==='kv_read_failed'||reason==='scan_budget')break;
  if(p.list_complete===true){cursor=null;break}if(!p.cursor||p.cursor===cursor||!keys.length){complete=false;reason='incomplete_cursor';break}cursor=p.cursor;if(listed>=MAX_CASES){complete=false;reason='scan_limit';break}
 }while(cursor)}catch{complete=false;reason='kv_list_failed'}
 if(!complete&&records.length===0)throw Error('No se pudo construir snapshot gerencial');
 // The registered seller directory is supplementary; it never adds cases or exposes PIN hashes.
 if(complete){try{const p=await kv.list({prefix:'seller:',limit:MAX_SELLERS});catalogComplete=p.list_complete===true;const keys=(p.keys||[]).map(k=>k.name);for(let i=0;i<keys.length;i+=BATCH)for(const row of await readBatch(kv,keys.slice(i,i+BATCH))){if(!row){catalogComplete=false;continue}if(sid(row.id)&&name(row.name))sellers.push({seller_id:sid(row.id),seller_name:name(row.name),active:row.active!==false})}}catch{catalogComplete=false}}else catalogComplete=false;
 if(s.epoch!==epoch){complete=false;reason='concurrent_change'}
 const canonical=new Map(sellers.map(x=>[x.seller_id,x.seller_name]));for(const r of records)if(canonical.has(r.dimensions.seller_id))r.dimensions.seller_name=canonical.get(r.dimensions.seller_id);
 // Historical seller IDs that no longer exist in the directory get one deterministic label.
 for(const r of records)if(r.dimensions.seller_id&&r.dimensions.seller_name&&!canonical.has(r.dimensions.seller_id))canonical.set(r.dimensions.seller_id,r.dimensions.seller_name);
 for(const r of records)if(canonical.has(r.dimensions.seller_id))r.dimensions.seller_name=canonical.get(r.dimensions.seller_id);
 const as_of=new Date().toISOString(),snap={id:crypto.randomUUID(),as_of,started,until:Date.now()+(complete?TTL:PARTIAL_TTL),records,sellers,quality:{scan_complete:complete,scan_reason:reason,keys_listed:listed,records_read:records.length,missing_records:Math.max(missing,listed-records.length),catalog_complete:catalogComplete,scan_limit:MAX_CASES}};if(s.epoch===epoch)s.snapshot=snap;return snap;
}
const blank=()=>({counts:Object.fromEntries(METRICS.map(x=>[x,0])),estimated_counts:{},amounts:Object.fromEntries(Object.keys(AMOUNTS).map(x=>[x,{cents:0,known_count:0,unknown_count:0}])),historically_rejected:0});
function accumulate(b,metrics,r,estimated=new Set(),historical=false){for(const m of metrics)b.counts[m]++;for(const m of estimated)b.estimated_counts[m]=(b.estimated_counts[m]||0)+1;if(historical)b.historically_rejected++;for(const [a,m] of Object.entries(AMOUNTS)){if(!metrics.has(m))continue;const v=a==='monto_solicitado'||a==='monto_rechazado'?r.requested:r.bank,cell=b.amounts[a];if(v===null)cell.unknown_count++;else{cell.known_count++;cell.cents+=v}}}
function finish(b,complete,cohort=false){const amounts={};for(const [k,v] of Object.entries(b.amounts)){const known_sum=v.known_count||!v.unknown_count?v.cents/100:null;amounts[k]={value:complete&&!v.unknown_count?known_sum:null,known_sum,known_count:v.known_count,unknown_count:v.unknown_count}}const out={counts:b.counts,amounts,estimated_counts:b.estimated_counts};if(cohort){const n=b.counts.ingresadas;out.historically_rejected=b.historically_rejected;out.rates={denominator:n,prequalification_approval_pct:complete&&n?Math.round(10000*b.counts.precalificacion_aprobada/n)/100:null,rejection_current_pct:complete&&n?Math.round(10000*b.counts.rechazadas_total/n)/100:null,bank_approval_pct:complete&&n&&!b.counts.banco_aprobado_indeterminado?Math.round(10000*b.counts.banco_aprobado/n)/100:null,finalized_pct:complete&&n?Math.round(10000*b.counts.finalizados/n)/100:null}}return out}
const group=(map,dimensions)=>{const k=JSON.stringify(dimensions);if(!map.has(k))map.set(k,{dimensions,b:blank()});return map.get(k).b};
function catalog(s){const sellers=new Map(),territories=new Map();for(const x of s.sellers)sellers.set(x.seller_id,{...x,kiosk_id:null,zascrm_seller_id:null,zasconnect_seller_id:null});for(const r of s.records){const d=r.dimensions,k=d.seller_id||'legacy:'+String(d.seller_name);if(!sellers.has(k))sellers.set(k,{seller_id:d.seller_id,seller_name:d.seller_name,active:null,kiosk_id:null,zascrm_seller_id:null,zasconnect_seller_id:null});const t={department:d.department,municipality:d.municipality};territories.set(JSON.stringify(t),t)}return {sellers:[...sellers.values()],territories:[...territories.values()],references_status:'not_available_in_source',territory_basis:'observed_in_cases'}}
function reports(s,from,to,params){const activity=blank(),cohorts=blank(),ar=new Map(),cr=new Map(),range=new Map(),reconGroups=new Map(),quality={undated_counts:{},history_at_limit:0,unknown_submission_dates:0,unknown_seller:0,unknown_department:0,unknown_municipality:0,bank_registration_without_known_amount:0};const newRecon=()=>({both:0,activity_only:0,cohort_only:0,activity_only_other_ingress:0,activity_only_unknown_ingress:0,activity_only_not_currently_rejected:0,cohort_only_no_rejection_in_range:0});const rec=newRecon();const inside=d=>d&&d>=from&&d<=to;let matched=0;
 for(const r of s.records){const d=r.dimensions;if(params.get('seller_id')&&d.seller_id!==params.get('seller_id')||params.get('department')&&norm(d.department)!==norm(params.get('department'))||params.get('municipality')&&norm(d.municipality)!==norm(params.get('municipality')))continue;matched++;
 if(!r.start)quality.unknown_submission_dates++;if(!d.seller_id)quality.unknown_seller++;if(!d.department)quality.unknown_department++;if(!d.municipality)quality.unknown_municipality++;if(r.history_at_limit)quality.history_at_limit++;for(const m of r.undated)quality.undated_counts[m]=(quality.undated_counts[m]||0)+1;
 const days=new Map(),all=new Set(),est=new Set(),verified=new Set();for(const e of r.events){if(!inside(e.date))continue;all.add(e.metric);if(e.estimated)est.add(e.metric);else verified.add(e.metric);if(!days.has(e.date))days.set(e.date,{m:new Set(),e:new Set()});const b=days.get(e.date);b.m.add(e.metric);if(e.estimated)b.e.add(e.metric)}for(const m of verified)est.delete(m);
 if(all.size){accumulate(activity,all,r,est);accumulate(group(range,d),all,r,est);for(const [date,b] of days)accumulate(group(ar,{date,...d}),b.m,r,b.e);if(all.has('banco_registrado')&&r.bank===null)quality.bank_registration_without_known_amount++}
 const inCohort=Boolean(inside(r.start)),cm=new Set(r.cohort),rejected=cm.has('rechazadas_total'),a=all.has('rechazadas_total'),b=inCohort&&rejected;
 if(a||b){const k=JSON.stringify(d);if(!reconGroups.has(k))reconGroups.set(k,{dimensions:d,counters:newRecon()});for(const x of [rec,reconGroups.get(k).counters]){if(a&&b)x.both++;else if(a){x.activity_only++;if(!r.start)x.activity_only_unknown_ingress++;else if(!inCohort)x.activity_only_other_ingress++;else x.activity_only_not_currently_rejected++}else if(b){x.cohort_only++;x.cohort_only_no_rejection_in_range++}}}
 if(inCohort){const e=new Set(['legacy_created_at','correction_only'].includes(r.submission_source)?['ingresadas']:[]);accumulate(cohorts,cm,r,e,r.everRejected);accumulate(group(cr,{date:r.start,...d}),cm,r,e,r.everRejected)}
 }
 const complete=s.quality.scan_complete,rows=(m,c=false)=>[...m.values()].map(({dimensions,b})=>({...dimensions,...finish(b,complete,c)})).sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.seller_id||a.seller_name||'').localeCompare(String(b.seller_id||b.seller_name||''))||String(a.department||'').localeCompare(String(b.department||''))||String(a.municipality||'').localeCompare(String(b.municipality||'')));
 return {activity:{basis:'event_date',totals:finish(activity,complete),rows:rows(ar),range_rows:rows(range)},cohorts:{basis:'first_submission_date_current_snapshot',totals:finish(cohorts,complete,true),rows:rows(cr,true)},reconciliation:{activity_rejected:activity.counts.rechazadas_total,cohort_current_rejected:cohorts.counts.rechazadas_total,...rec,difference:activity.counts.rechazadas_total-cohorts.counts.rechazadas_total,rows:[...reconGroups.values()].map(({dimensions,counters})=>({...dimensions,...counters,activity_rejected:counters.both+counters.activity_only,cohort_current_rejected:counters.both+counters.cohort_only,difference:counters.activity_only-counters.cohort_only}))},quality:{...quality,matched_records:matched}};
}
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','x-credizas-api-version':'1',...extra}});
export async function handleZasControl(url,env,path){
 const q=url.searchParams,from=q.get('from'),to=q.get('to'),isCatalog=path.endsWith('/catalogs');
 const allowed=new Set(isCatalog?['snapshot_id']:['from','to','seller_id','department','municipality','snapshot_id']);for(const k of q.keys())if(!allowed.has(k)||q.getAll(k).length!==1)return json({ok:false,code:'INVALID_QUERY',error:'Parámetro no admitido o duplicado.'},400);
 if(!isCatalog&&(!validDay(from)||!validDay(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>=MAX_DAYS))return json({ok:false,code:'INVALID_RANGE',error:'Indica from/to YYYY-MM-DD inclusivos, máximo 366 días.'},400);
 if(!env.CREDIZAS_KV)return json({ok:false,code:'KV_UNAVAILABLE',error:'KV no configurado.'},503,{'retry-after':'60'});
 const s=state(env.CREDIZAS_KV);let snap=s.snapshot;const cached=Boolean(snap&&snap.until>Date.now());
 if(q.has('snapshot_id')&&(!cached||snap.id!==q.get('snapshot_id')))return json({ok:false,code:'SNAPSHOT_UNAVAILABLE',error:'Snapshot expirado, invalidado o no disponible en esta instancia. Consulta daily-results sin snapshot_id.'},409);
 if(!cached){if(s.loading)return json({ok:false,code:'SNAPSHOT_LOADING',error:'Ya existe una lectura en esta instancia. Reintenta más tarde.'},503,{'retry-after':'5'});s.loading=true;try{snap=await scan(env.CREDIZAS_KV,s)}catch{return json({ok:false,code:'SNAPSHOT_UNAVAILABLE',error:'No se pudo leer el snapshot. Reintenta más tarde.'},503,{'retry-after':'60'})}finally{s.loading=false}};
 const common={ok:true,schema_version:'1.0',timezone:'America/Guatemala',currency:'GTQ',snapshot:{id:snap.id,as_of:snap.as_of,started_at:snap.started,expires_at:new Date(snap.until).toISOString(),cached,storage:'worker_memory',consistency:'eventual'},quality:{...snap.quality,partial:!snap.quality.scan_complete,counts_are_observed:true,history_may_be_truncated:true,amount_basis:'latest_record_at_snapshot_not_historical_event_value'}};
 if(isCatalog)return json({...common,catalogs:catalog(snap)});
 const r=reports(snap,from,to,q);common.quality={...common.quality,...r.quality,has_undated_events:Object.keys(r.quality.undated_counts).length>0,has_estimated_activity:Object.keys(r.activity.totals.estimated_counts).length>0,has_estimated_cohort_ingress:Object.keys(r.cohorts.totals.estimated_counts).length>0};const base={...common,range:{from,to},reconciliation:r.reconciliation};
 if(path.endsWith('/cohorts'))return json({...base,...r.cohorts});
 return json({...base,...r.activity,cohorts:r.cohorts,catalogs:catalog(snap)});
}
