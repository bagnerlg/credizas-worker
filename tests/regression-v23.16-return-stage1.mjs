import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import worker from '../src/index.js';
class KV {m=new Map();async get(k){return this.m.get(k)??null}async put(k,v){this.m.set(k,String(v))}async delete(k){this.m.delete(k)}async list({prefix='',limit=1000,cursor}={}){const ks=[...this.m.keys()].filter(k=>k.startsWith(prefix)).sort(),i=Number(cursor||0),end=Math.min(i+limit,ks.length);return {keys:ks.slice(i,end).map(name=>({name})),list_complete:end===ks.length,cursor:end===ks.length?undefined:String(end)}}}
class R2 {m=new Map();async put(k,v,opts){this.m.set(k,{bytes:await new Response(v).arrayBuffer(),opts})}async delete(k){this.m.delete(k)}async get(k){const o=this.m.get(k);return o?{body:o.bytes,writeHttpMetadata(h){h.set('content-type',o.opts?.httpMetadata?.contentType||'application/octet-stream')}}:null}}
const env={CREDIZAS_KV:new KV(),CREDIZAS_FILES:new R2(),ADMIN_USER:'admin',ADMIN_PASSWORD:'dummy',ADMIN_SESSION_SECRET:'dummy-test-session-secret',OPENAI_API_KEY:'dummy-test-key',R2_QUOTA_ENABLED:'false'};
const base='https://credizas.test';
async function call(path,method='GET',body,token,extra={}){const h=new Headers(extra);if(token)h.set('authorization','Bearer '+token);if(body!==undefined&&!(body instanceof FormData)&&!(body instanceof Uint8Array)){h.set('content-type','application/json');body=JSON.stringify(body)}return worker.fetch(new Request(base+path,{method,headers:h,body}),env)}
const raw=(...a)=>call(...a), api=(path,...a)=>call('/api/v1'+path,...a);
const register=async name=>{const r=await raw('/api/seller/register','POST',{name,pin:'1234'});return {id:(await r.json()).seller.id,cookie:r.headers.get('set-cookie').split(';')[0]}};
const s1=await register('Asesor Uno'),s2=await register('Asesor Dos');
const adminCookie=(await raw('/api/admin/login','POST',{user:'admin',password:'dummy'})).headers.get('set-cookie').split(';')[0];
assert.equal((await api('/me')).status,503);
const keys=[];function key(id,role,scopes,seller_ids=[],enabled=true){const token=randomBytes(32).toString('hex');keys.push({id,role,scopes,seller_ids,enabled,sha256:createHash('sha256').update(token).digest('hex')});return token}
const seller=key('seller','seller',['read','write'],[s1.id]),other=key('other','seller',['read','write'],[s2.id]),ro=key('read-only','seller',['read'],[s1.id]),admin=key('admin','admin',['read','write']),del=key('delete','admin',['delete']),multi=key('multi','seller',['read','write'],[s1.id,s2.id]),disabled=key('disabled','admin',['read'],[],false);env.CREDIZAS_API_KEYS_JSON=JSON.stringify(keys);
assert.equal((await api('/me','GET',undefined,undefined,{cookie:adminCookie})).status,401);
assert.equal((await api('/me','GET',undefined,disabled)).status,401);
assert.equal((await api('/me','GET',undefined,multi)).status,403);
assert.equal((await api('/me','GET',undefined,multi,{'x-credizas-seller-id':s2.id})).status,200);
assert.equal((await api('/me','GET',undefined,seller,{'x-credizas-seller-id':s2.id})).status,403);
assert.equal((await api('/admin/analytics','GET',undefined,seller,{cookie:adminCookie})).status,403);
assert.equal((await api('/stage1/submit','POST',{},ro)).status,403);
assert.equal((await api('/admin/cases/x','DELETE',undefined,admin)).status,403);
assert.equal((await api('/stage1/simulate','POST',{},admin)).status,404);
assert.equal((await api('/admin/login','POST',{},admin)).status,404);
assert.equal((await api('/seller/register','POST',{},admin)).status,403);
assert.equal((await raw('/api/admin/me','GET',undefined,admin)).status,401);
assert.equal((await raw('/api/admin/me','GET',undefined,undefined,{cookie:adminCookie})).status,200);
assert.equal((await api('/me','GET',undefined,seller)).headers.get('set-cookie'),null);
const ops=await (await api('/operations','GET',undefined,admin)).json();assert(ops.operations.some(o=>o.path==='/admin/export.xls'));assert(!ops.operations.some(o=>o.scope==='delete'));
assert.equal((await (await api('/estimate?total=1000','GET',undefined,seller)).json()).monto_total_solicitado,1100);assert.equal((await (await api('/rules','GET',undefined,seller)).json()).referencias,3);
const realFetch=globalThis.fetch;globalThis.fetch=async (target,opts)=>{const u=new URL(String(target));if(u.hostname==='api.zashome.com.gt'&&u.pathname.endsWith('/catalog'))return Response.json({data:[{producto_id:'c1',sku:'COMBO1',nombre:'Combo prueba',tipo_producto:'Combo',precio:1000,activo:true}]});if(u.hostname==='api.openai.com')return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({fields:[],warnings:[]})}]}]});throw new Error('unexpected '+u)};
async function expect(path,method,body,token,status=200,extra){const r=await api(path,method,body,token,extra);const text=await r.text();assert.equal(r.status,status,path+' '+text);return JSON.parse(text)}
const img=()=>new File([new Uint8Array([255,216,255,217])],'test.jpg',{type:'image/jpeg'});const pdf=()=>new File(['%PDF-1.4\n%%EOF'],'test.pdf',{type:'application/pdf'});
const payload={expediente:{id:'integration-case',vendedor_id:s2.id},datos_basicos:{nombre_completo:'Cliente simulado',numero_dpi:'1234567890123',fecha_nacimiento:'1985-04-07',nit:'CF',numero_celular:'45671234',estado_civil:'SOLTERO',genero:'MASCULINO'},informacion_complementaria:{ingreso_promedio_mensual:5000,fuente_ingresos:'SALARIO',origen_ingresos:'SALARIO INFORMAL',subtipo_ingreso:'SIN DESCUENTO IGSS',tipo_vivienda:'PROPIA',departamento:'GUATEMALA',municipio:'GUATEMALA',nivel_educacion:'DIVERSIFICADO'},solicitud:{productos:[{fuente:'ZASHOME',tipo:'COMBO',producto_id:'c1',sku:'COMBO1',cantidad:1}]},control:{revision_humana:true}};
const fd=new FormData();fd.set('payload_json',JSON.stringify(payload));fd.set('dpi_front',img());fd.set('dpi_back',img());
const result=await expect('/stage1/submit','POST',fd,seller);assert.equal(result.result.stage1_data.expediente.vendedor_id,s1.id);assert.equal(result.result.stage1_data.solicitud.monto_total_solicitado,1100);
const id='integration-case';const casePath='/cases/'+id;const read=()=>expect(casePath,'GET',undefined,seller);
assert.equal((await read()).case.stage1_documents.front.length,1);
await expect(casePath,'GET',undefined,other,403);await expect('/stage3/no-answer','POST',{case_id:id},other,403);
assert.equal((await api(casePath+'/documents/stage1-front-0','GET',undefined,other)).status,403);assert.equal((await api(casePath+'/documents/stage1-front-0','GET',undefined,seller)).status,200);
await expect(casePath+'/pdf/stage1','PUT',new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF')),seller);
const control=(etapa,estado,detalle='')=>expect('/admin/cases/'+id+'/control','PATCH',{etapa,estado,detalle},admin);
await control('PRECALIFICACION','REQUIERE DATOS','Corregir NIT');assert.equal((await read()).permissions.edit_stage1,true);
const corrected=structuredClone(payload);corrected.control.respuesta_vendedor='NIT corregido';await expect('/stage1/submit','POST',corrected,seller);assert.equal((await read()).summary.estado_precalificacion,'REINGRESADO');
await control('PRECALIFICACION','APROBADA');await expect('/admin/stage3/'+id+'/quotes','POST',{options:[{term_months:6,monthly_payment:200}],down_payment:0},admin);
await expect('/stage3/no-answer','POST',{case_id:id},seller);assert.equal((await read()).summary.estado_paso3,'CLIENTE NO CONTESTA');await expect('/stage3/resume','POST',{case_id:id},seller);
await expect('/stage3/ratify','POST',{case_id:id,selected_index:0},seller);assert.equal((await read()).permissions.start_stage2,true);
await expect('/stage3/no-documents','POST',{case_id:id},seller);await expect('/stage3/resume','POST',{case_id:id},seller);
const docs=new FormData();docs.set('case_id',id);docs.set('selfie',img());docs.append('utility_files',img());await expect('/stage2/extract','POST',docs,seller);
const final={workflow:{reviewed_by_user:true},stage1:{expediente:{id}},stage2:{expediente:{id},domicilio:{direccion_completa:'Dirección de prueba'},digitacion:{giro_oficio:'Oficio prueba',direccion_empresa:'Dirección prueba',telefono_empresa:'12345678',antiguedad:'2 años'},referencias:Array.from({length:3},(_,i)=>({nombre_completo:'Referencia '+i,parentesco:'Amigo',celular:'12345678',mayor_edad_confirmado:'SI',mismo_domicilio:'NO',certifica_datos:'SI',localizable:'SI'})),control:{revision_humana:true}}};
await expect('/final/submit','POST',final,seller);await expect(casePath+'/pdf/final','PUT',new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF')),seller);
// Reproduce P1 approved, P2 submitted and terms ratified, then return P1 for correction.
const before=(await read()).case;
assert.equal(before.stage1.control.estado,'APROBADA');assert.equal(before.stage2.control.estado,'SUBIDA');assert.equal(before.stage3.seller_ratification.confirmed,true);
const nativeControl=(estado,detalle='',cookie=adminCookie)=>raw('/api/admin/cases/'+id+'/control','PATCH',{etapa:'PRECALIFICACION',estado,detalle},undefined,{cookie});
assert.equal((await nativeControl('REQUIERE DATOS','',adminCookie)).status,400);
assert.equal((await nativeControl('REQUIERE DATOS','Corregir NIT',s1.cookie)).status,401);
const changed=await nativeControl('REQUIERE DATOS','Corregir NIT');assert.equal(changed.status,200);const summary=(await changed.json()).case;
assert.equal(summary.estado_precalificacion,'REQUIERE DATOS');assert.equal(summary.proceso,'PRECALIFICACION');assert.equal(summary.pending_for,'VENDEDOR');assert.equal(summary.detalle,'Corregir NIT');
let d=await read();assert.equal(d.permissions.edit_stage1,true);assert.equal(d.permissions.edit_stage2,false);assert.equal(d.permissions.start_stage2,false);assert.equal(d.permissions.requirement,'Corregir NIT');assert.equal(d.case.estado,'REQUIERE DATOS');assert.deepEqual(d.case.stage2,before.stage2);assert.deepEqual(d.case.stage2_documents,before.stage2_documents);assert.deepEqual(d.case.stage3,before.stage3);
const webSeller=await (await raw('/api/seller/cases?page=1&page_size=20','GET',undefined,undefined,{cookie:s1.cookie})).json();assert.equal(webSeller.cases.find(c=>c.id===id).estado_precalificacion,'REQUIERE DATOS');
const webAdmin=await (await raw('/api/admin/cases?status=REQUIERE%20DATOS','GET',undefined,undefined,{cookie:adminCookie})).json();assert(webAdmin.cases.some(c=>c.id===id&&c.pending_for==='VENDEDOR'));
await expect('/final/submit','POST',final,seller,403);await expect('/admin/cases/'+id+'/control','PATCH',{etapa:'FORMALIZACION DE CREDITO',estado:'APROBADA'},admin,400);
const corrected2=structuredClone(payload);corrected2.datos_basicos.nit='1234567';corrected2.control.respuesta_vendedor='NIT corregido';await expect('/stage1/submit','POST',corrected2,seller);d=await read();assert.equal(d.summary.estado_precalificacion,'REINGRESADO');assert.equal(d.summary.pending_for,'ADMINISTRADOR');assert.equal(d.case.stage1.data.datos_basicos.nit,'1234567');assert.deepEqual(d.case.stage2,before.stage2);assert.deepEqual(d.case.stage2_documents,before.stage2_documents);assert.equal(d.case.created_at,before.created_at);assert.equal(d.case.ultimo_requerimiento,'');assert(d.case.history.some(h=>h.event==='ADMIN_CONTROL_PRECALIFICACION'&&h.detail==='Corregir NIT'));assert.equal(d.case.stage3.seller_ratification.confirmed,true);
await control('PRECALIFICACION','APROBADA');d=await read();assert.equal(d.summary.estado_formalizacion,'SUBIDA');assert.equal(d.summary.pending_for,'ADMINISTRADOR');assert.deepEqual(d.case.stage2,before.stage2);
// If a correction affects the requested amount, the old quote is retained as history but cannot be reused.
await control('PRECALIFICACION','REQUIERE DATOS','Cambiar cantidad');const larger=structuredClone(corrected2);larger.solicitud.productos[0].cantidad=2;await expect('/stage1/submit','POST',larger,seller);d=await read();assert.equal(d.case.stage3.quotes,undefined);assert.equal(d.case.stage3.seller_ratification,undefined);assert.equal(d.case.stage3.prequalification_revisions[0].previous_amount,1100);assert.equal(d.case.stage3.prequalification_revisions[0].new_amount,2200);assert.deepEqual(d.case.stage2_documents,before.stage2_documents);
await control('PRECALIFICACION','APROBADA');assert.equal((await read()).summary.pending_detail,'Enviar cuotas bancarias');await expect('/final/submit','POST',final,seller,403);await expect('/admin/stage3/'+id+'/quotes','POST',{options:[{term_months:6,monthly_payment:400}],down_payment:0},admin);await expect('/stage3/ratify','POST',{case_id:id,selected_index:0},seller);assert.equal((await read()).permissions.edit_stage2,true);
// Actual generated browser functions (no graphical browser).
const vm=await import('node:vm');for(const path of ['/','/admin']){const html=await (await raw(path)).text();const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(Boolean);for(const js of scripts)new vm.Script(js);const code=scripts.join('\n');if(path==='/admin'){const ctx=vm.createContext({esc:v=>String(v??''),labelState:v=>v});vm.runInContext(code.slice(code.indexOf('function stateClass'),code.indexOf('function render(){')),ctx);const markup=ctx.stageControlView(summary);assert(markup.includes('data-save-stage="PRECALIFICACION"'));assert(markup.includes('Formalización en pausa'));assert(ctx.nextAdminAction(summary).includes('Esperando corrección de Precalificación'));}else{const ctx=vm.createContext({});vm.runInContext(code.slice(code.indexOf('function actionForCase'),code.indexOf('function trackingRank')),ctx);assert.equal(ctx.actionForCase(summary).label,'Corregir Precalificación');}}
globalThis.fetch=realFetch;console.log('OK V23.16: devolución P1 con P2 SUBIDA, detalle, permisos, listados, reingreso, conservación de documentos, nuevas cuotas si cambia monto, render JS.');
