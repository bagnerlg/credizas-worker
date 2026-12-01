import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import worker from '../src/index.js';
class KV {
  m=new Map(); lists=0; keysRead=0; bulk=0; writes=0; caseWrites=0; deletes=0; failLists=false;
  async get(k,opts){if(Array.isArray(k)){this.bulk++;this.keysRead+=k.length;return new Map(k.map(x=>[x,this.m.has(x)?JSON.parse(this.m.get(x)):null]));}this.keysRead++;return this.m.get(k)??null}
  async put(k,v){this.writes++;if(k.startsWith('case:'))this.caseWrites++;this.m.set(k,String(v))}
  async delete(k){this.deletes++;this.m.delete(k)}
  async list({prefix='',limit=1000,cursor}={}){this.lists++;if(this.failLists)throw new Error('KV quota exceeded');const keys=[...this.m.keys()].filter(k=>k.startsWith(prefix)).sort(),i=Number(cursor||0),end=Math.min(keys.length,i+limit);return {keys:keys.slice(i,end).map(name=>({name})),list_complete:end===keys.length,cursor:end===keys.length?undefined:String(end)}}
}
class R2 {m=new Map();async put(k,v,opts){this.m.set(k,{bytes:await new Response(v).arrayBuffer(),opts})}async delete(k){this.m.delete(k)}async get(k){const o=this.m.get(k);return o?{body:o.bytes,writeHttpMetadata(h){h.set('content-type',o.opts?.httpMetadata?.contentType||'application/octet-stream')}}:null}}
const kv=new KV(),env={CREDIZAS_KV:kv,CREDIZAS_FILES:new R2(),ADMIN_USER:'admin',ADMIN_PASSWORD:'dummy',ADMIN_SESSION_SECRET:'dummy-session-secret',R2_QUOTA_ENABLED:'true'};
const host='https://test.credizas.invalid';
async function call(path,{method='GET',body,cookie='',token}={}){const headers=new Headers({cookie});if(token)headers.set('authorization','Bearer '+token);if(body!==undefined&&!(body instanceof FormData)){headers.set('content-type','application/json');body=JSON.stringify(body)}return worker.fetch(new Request(host+path,{method,headers,body}),env)}
async function request(path,opts={},status=200){const res=await call(path,opts),d=await res.json();assert.equal(res.status,status,JSON.stringify(d));return d}
async function register(name){const res=await call('/api/seller/register',{method:'POST',body:{name,pin:'1234'}});assert.equal(res.status,200);return {cookie:res.headers.get('set-cookie').split(';')[0],...(await res.json()).seller}}
const a=await register('Asesor A'),b=await register('Asesor B');const admin=(await call('/api/admin/login',{method:'POST',body:{user:'admin',password:'dummy'}})).headers.get('set-cookie').split(';')[0];
const token=randomBytes(32).toString('hex');env.CREDIZAS_API_KEYS_JSON=JSON.stringify([{id:'a',role:'seller',scopes:['read','write'],seller_ids:[a.id],enabled:true,sha256:createHash('sha256').update(token).digest('hex')}]);
const now=new Date().toISOString(),record=(id,owner=a)=>({id,vendedor_id:owner.id,vendedor:owner.name,created_at:now,updated_at:now,stage1:{control:{estado:'SUBIDA'},data:{datos_basicos:{nombre_completo:'Cliente '+id},informacion_complementaria:{departamento:'GUATEMALA'}}},history:[]});
for(let i=0;i<237;i++){const id='case-'+String(i).padStart(3,'0');await kv.put('case:'+id,JSON.stringify(record(id,i<75?a:b)))}
const startLists=kv.lists,startReads=kv.keysRead;
const p1=await request('/api/seller/cases?page=1&page_size=20',{cookie:a.cookie});assert.equal(p1.pagination.total,75);assert.equal(p1.cases.length,20);assert.equal(p1.pagination.pages,4);
const coldReads=kv.keysRead-startReads;assert.equal(kv.lists-startLists,1);assert(kv.bulk>0);
const p2=await request('/api/seller/cases?page=2&page_size=20',{cookie:a.cookie});assert.equal(p2.cases.length,20);assert(!p1.cases.some(x=>p2.cases.some(y=>y.id===x.id)));
const last=await request('/api/seller/cases?page=999&page_size=20',{cookie:a.cookie});assert.equal(last.pagination.page,4);assert.equal(last.cases.length,15);
assert.equal((await request('/api/seller/cases?q=case-236',{cookie:a.cookie})).pagination.total,0);
assert.equal((await request('/api/admin/cases?q=case-236&page_size=10',{cookie:admin})).pagination.total,1);
assert.equal((await request('/api/admin/cases?page_size=50',{cookie:admin})).pagination.total,237);
await request('/api/seller/cases?page_size=101',{cookie:a.cookie},400);
let cursor='',seen=[];do{const result=await request('/api/v1/cases?limit=15'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{token});seen.push(...result.cases.map(r=>r.id));cursor=result.next_cursor}while(cursor);assert.equal(seen.length,75);assert.equal(new Set(seen).size,75);assert(seen.every(x=>Number(x.slice(5))<75));
assert.equal((await request('/api/v1/cases?updated_since=2099-01-01T00:00:00Z',{token})).cases.length,0);
const listCount=kv.lists;assert.equal(listCount-startLists,1,'Only the initial cold snapshot lists keys');
await request('/api/admin/analytics?type=month',{cookie:admin});assert.equal(kv.lists,listCount);
assert.equal((await call('/api/admin/export.xls',{cookie:admin})).status,200);assert.equal(kv.lists,listCount);
await request('/api/admin/cases/case-000/control',{cookie:admin,method:'PATCH',body:{etapa:'PRECALIFICACION',estado:'EN REVISION'}});const changed=await request('/api/seller/cases?q=case-000',{cookie:a.cookie});assert.equal(changed.cases[0].estado_precalificacion,'EN REVISION');assert.equal(kv.lists,listCount+1);
// KV quota history read stays bounded without disabling protections.
let before=kv.keysRead;const quota1=await request('/api/admin/r2-quota',{cookie:admin});assert.equal(quota1.ok,true);const quotaCold=kv.keysRead-before;before=kv.keysRead;await request('/api/admin/r2-quota',{cookie:admin});const quotaWarm=kv.keysRead-before;assert.equal(quotaCold,32);assert.equal(quotaWarm,2);
// On quota failure no partial response; snapshot invalidated by real mutation.
await request('/api/admin/cases/case-001/control',{cookie:admin,method:'PATCH',body:{etapa:'PRECALIFICACION',estado:'EN REVISION'}});kv.failLists=true;const fail=await call('/api/v1/cases',{token});assert.equal(fail.status,503);assert.equal(fail.headers.get('retry-after'),'60');assert.equal((await call('/api/admin/cases',{cookie:admin})).status,503);kv.failLists=false;
const img=()=>new File([new Uint8Array([255,216,255,217])],'prueba.jpg',{type:'image/jpeg'});
const dpi=(mode)=>{const f=new FormData();f.set('dpi_front',img());f.set('dpi_back',img());if(mode)f.set('extraction_mode',mode);return f};
const originalFetch=globalThis.fetch;let openaiCalls=0;
globalThis.fetch=async (target)=>{const u=new URL(String(target));if(u.hostname==='api.openai.com'){openaiCalls++;return Response.json({error:{message:'simulated quota exceeded'}},{status:429})}throw Error('Unexpected URL '+u)};
const noKey=await request('/api/stage1/extract',{method:'POST',cookie:a.cookie,body:dpi()});assert.equal(noKey.meta.extraction_mode,'local_ocr');assert.equal(noKey.extraction.dpi_quality.anverso_legible,null);assert.equal(openaiCalls,0);
env.OPENAI_API_KEY='dummy-key';const error=await request('/api/v1/stage1/extract',{method:'POST',token,body:dpi()});assert.equal(error.meta.extraction_mode,'local_ocr');assert.equal(openaiCalls,1);
const manual=await request('/api/stage1/extract',{method:'POST',cookie:admin,body:dpi('manual')});assert.equal(manual.meta.extraction_mode,'manual');assert.equal(openaiCalls,1);
await request('/api/stage1/extract',{method:'POST',body:dpi()},401);
const f=new FormData();f.set('dpi_front',img());await request('/api/stage1/extract',{method:'POST',cookie:a.cookie,body:f},400);
const ready=(id,owner=a,formal=false)=>{const rec=record(id,owner);rec.stage1.control.estado='APROBADA';rec.stage1.data.informacion_complementaria={fuente_ingresos:'SALARIO',origen_ingresos:'SALARIO INFORMAL',subtipo_ingreso:'SIN DESCUENTO IGSS'};rec.stage3={status:'RATIFICADO',seller_ratification:{confirmed:true,term_months:6,monthly_payment:200}};if(formal)rec.stage2={control:{estado:'APROBADA'}};return rec};
await kv.put('case:ready',JSON.stringify(ready('ready')));await kv.put('case:bank',JSON.stringify(ready('bank',a,true)));
const docs=(id='ready',mode)=>{const f=new FormData();f.set('case_id',id);f.set('selfie',img());f.append('utility_files',img());if(mode)f.set('extraction_mode',mode);return f};
await request('/api/stage2/extract',{method:'POST',cookie:b.cookie,body:docs()},403);const writesBefore=kv.caseWrites;
const stage2=await request('/api/stage2/extract',{method:'POST',cookie:a.cookie,body:docs()});assert.equal(stage2.meta.extraction_mode,'local_ocr');assert.equal(stage2.documents.selfie.length,1);assert.equal(stage2.documents.utility.length,1);assert.equal(stage2.extraction.selfie_check.persona_visible,null);assert.equal(kv.caseWrites-writesBefore,1);
const read=await request('/api/seller/cases/ready',{cookie:a.cookie});assert.equal(read.case.stage2_draft.extraction_mode,'local_ocr');assert(read.case.history.some(h=>h.event==='STAGE2_REVISION_MANUAL_REQUERIDA'));
const final={workflow:{reviewed_by_user:true},stage1:{expediente:{id:'ready'}},stage2:{expediente:{id:'ready'},domicilio:{direccion_completa:'Domicilio simulado'},digitacion:{giro_oficio:'Oficio',direccion_empresa:'Dirección',telefono_empresa:'12345678',antiguedad:'2 años'},referencias:Array.from({length:3},(_,i)=>({nombre_completo:'Referencia '+i,parentesco:'Amigo',celular:'12345678',mayor_edad_confirmado:'SI',mismo_domicilio:'NO',certifica_datos:'SI',localizable:'SI'})),control:{revision_humana:true}}};
await request('/api/v1/final/submit',{method:'POST',token,body:final});
const bank=(amount=1000)=>{const fd=new FormData();fd.set('data',JSON.stringify({authorization_number:'123456789012',approved_amount:amount,down_payment:0,term_months:6,monthly_payment:200,response_date:'2026-12-01',extraction_mode:'manual'}));fd.set('image',img());return fd};
await request('/api/admin/stage3/bank/bank-approval-ocr',{method:'POST',cookie:admin,body:bank('')},400);const approval=await request('/api/admin/stage3/bank/bank-approval-ocr',{method:'POST',cookie:admin,body:bank()});assert.equal(approval.case.stage3.bank_approval.source,'MANUAL_REVIEW');assert.equal(approval.case.stage3.bank_approval.down_payment,0);assert.equal(approval.case.stage3_documents.bank_approval_image.length,1);
const sellerHtml=await (await call('/')).text(),adminHtml=await (await call('/admin')).text();for(const id of ['sellerPageInfo','sellerPrevPage','sellerNextPage','sellerRefreshBtn','stage1ManualBtn','stage2ManualBtn','bankManualBtn'])assert(sellerHtml.includes('id="'+id+'"'));for(const id of ['adminPageInfo','adminPrevPage','adminNextPage'])assert(adminHtml.includes('id="'+id+'"'));assert(!sellerHtml.includes('id="sellerAutoRefresh"'));assert(!sellerHtml.includes('function startSellerAutoRefresh')); 
globalThis.fetch=originalFetch;
console.log(JSON.stringify({cases:237,coldKeysRead:coldReads,listsInitial:1,listsForSubsequentPagesApiAnalyticsExport:0,r2ColdKeys:quotaCold,r2WarmKeys:quotaWarm,stage2CaseWrites:1}));
console.log('OK V23.13: páginas UI/API, autorización, cache e invalidación, cuota R2, pausa por error, OpenAI ausente y 429, revisión manual, archivos obligatorios, envío y banco.');
