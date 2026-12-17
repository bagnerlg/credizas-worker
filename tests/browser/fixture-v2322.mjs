// Local-only UI smoke-test fixture: in-memory data, no production bindings.
import http from 'node:http';
import worker from '../../src/index.js';
class KV {m=new Map();async get(k){if(Array.isArray(k))return new Map(k.map(x=>[x,this.m.has(x)?JSON.parse(this.m.get(x)):null]));return this.m.get(k)??null}async put(k,v){if(k.startsWith("case:")&&JSON.parse(v)?.stage1?.control?.detalle==="Fallo KV de prueba")throw new Error("simulated daily write quota");this.m.set(k,String(v))}async delete(k){this.m.delete(k)}async list({prefix='',limit=1000,cursor}={}){const keys=[...this.m.keys()].filter(k=>k.startsWith(prefix)).sort(),i=Number(cursor||0),end=Math.min(keys.length,i+limit);return {keys:keys.slice(i,end).map(name=>({name})),list_complete:end===keys.length,cursor:end===keys.length?undefined:String(end)}}}
class R2 {m=new Map();async put(k,v,opts){this.m.set(k,{bytes:await new Response(v).arrayBuffer(),opts})}async delete(k){this.m.delete(k)}async get(k){const o=this.m.get(k);return o?{body:o.bytes,writeHttpMetadata(h){h.set('content-type',o.opts?.httpMetadata?.contentType||'application/octet-stream')}}:null}}
const env={CREDIZAS_KV:new KV(),CREDIZAS_FILES:new R2(),ADMIN_USER:'admin',ADMIN_PASSWORD:'dummy',ADMIN_SESSION_SECRET:'local-test-session-secret',R2_QUOTA_ENABLED:'false'};
const response=await worker.fetch(new Request('http://localhost/api/seller/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Asesor prueba',pin:'1234'})}),env);const seller=(await response.json()).seller;
const now=new Date().toISOString();
function record(id,ready=false,bank=false){const s1={control:{estado:ready?'APROBADA':'SUBIDA'},data:{expediente:{id,vendedor:seller.name,vendedor_id:seller.id},datos_basicos:{nombre_completo:'Cliente '+id,numero_dpi:'1234567890123'},informacion_complementaria:{fuente_ingresos:'SALARIO',origen_ingresos:'SALARIO INFORMAL',subtipo_ingreso:'SIN DESCUENTO IGSS',departamento:'GUATEMALA',municipio:'GUATEMALA'}}};return {id,vendedor_id:seller.id,vendedor:seller.name,created_at:now,updated_at:now,stage1:s1,...(ready?{stage3:{status:'RATIFICADO',seller_ratification:{confirmed:true,term_months:6,monthly_payment:200}}}:{}),...(bank?{stage2:{control:{estado:'APROBADA'}}}:{}),history:[]}}
for(let i=0;i<35;i++){const id='case-'+String(i).padStart(2,'0');await env.CREDIZAS_KV.put('case:'+id,JSON.stringify(record(id)))}
await env.CREDIZAS_KV.put('case:ready',JSON.stringify(record('ready',true)));await env.CREDIZAS_KV.put('case:bank',JSON.stringify(record('bank',true,true)));
const returned=record('return-p1',true);returned.stage2={control:{estado:'SUBIDA'},data:{domicilio:{direccion_completa:'Dirección ficticia'}}};returned.stage2_documents={selfie:[{key:'test-selfie'}]};returned.stage3.quotes={options:[{term_months:6,monthly_payment:200}],down_payment:0};await env.CREDIZAS_KV.put('case:return-p1',JSON.stringify(returned));
// Relative timestamps for overdue, on-time, attended-late and shared cases.
const ago=h=>new Date(Date.now()-h*3600000).toISOString();
for(const [id,h,done] of [['late-old',96,false],['late-new',30,false],['on-time',2,false],['done-late',70,true]]){
 const r=record(id,done);r.stage1.submitted_at=ago(h);r.history=[{event:'STAGE1_SUBIDA',at:ago(h)}];
 if(done){r.history.push({event:'ADMIN_CONTROL_PRECALIFICACION',at:ago(30),to_state:'APROBADA',from_state:'SUBIDA'});delete r.stage3;}
 await env.CREDIZAS_KV.put('case:'+id,JSON.stringify(r));
}
globalThis.fetch=async input=>{const url=new URL(String(input));if(url.hostname==='api.zashome.com.gt')return Response.json({data:[]});throw new Error('External requests disabled in fixture')};
const server=http.createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks);const response=await worker.fetch(new Request('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body}: {})}),env);res.statusCode=response.status;for(const [k,v] of response.headers)if(k!=='set-cookie')res.setHeader(k,v);const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);res.end(Buffer.from(await response.arrayBuffer()))}catch(e){res.statusCode=500;res.end(String(e))}});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
