// Versioned server-to-server API. No browser cookies or user-supplied role headers.
const identities = new WeakMap();
export const integrationIdentity = request => identities.get(request);
const id = '[A-Za-z0-9_-]{1,128}';
const route = (method,path,role,scope,description) => ({method,path,role,scope,description,regex:new RegExp('^'+path.replaceAll(':id',id)+'$')});
const common='both', seller='seller', admin='admin';
export const operations = [
  route('GET','/me',common,'read','Identidad y permisos'),
  route('GET','/operations',common,'read','Operaciones autorizadas'),
  route('GET','/cases',common,'read','Listado paginado de expedientes'),
  route('GET','/cases/:id',common,'read','Expediente completo, historial y permisos'),
  route('GET','/health',common,'read','Estado del servicio'),
  route('GET','/rules',common,'read','Reglas y opciones de formularios'),
  route('GET','/estimate',common,'read','Estimación comercial de crédito'),
  route('GET','/catalog',common,'read','Catálogo ZasHome'),
  ...['departments','municipalities','towns','zones','check'].map(x=>route('GET','/coverage/'+x,common,'read','Directorio y cobertura BDA')),
  ...['access','products'].map(x=>route('GET','/fcb/'+x,common,'read','Inventario FCB autorizado')),
  route('GET','/location/resolve',common,'read','Resolver ubicación'),
  route('GET','/examples',common,'read','Ejemplos documentales'),
  route('GET','/examples/:id',common,'read','Descargar ejemplo'),
  route('GET','/cases/:id/documents/:id',common,'read','Descargar documento'),
  ...['stage1','final'].map(x=>route('PUT','/cases/:id/pdf/'+x,common,'write','Guardar PDF generado por interfaz')),
  route('DELETE','/cases/:id/draft',common,'write','Borrar borrador de análisis'),
  ...['stage1/extract','stage1/submit','stage2/extract','final/submit'].map(x=>route('POST','/'+x,common,'write','Captura, extracción o envío de etapa')),
  ...['no-answer','no-documents','resume','ratify','reject','delivery'].map(x=>route('POST','/stage3/'+x,seller,'write','Acción de vendedor')),
  ...['stage1','final'].flatMap(x=>[route('GET','/seller/pdf/:id/'+x,seller,'read','Descargar PDF'),route('GET','/admin/pdf/:id/'+x,admin,'read','Descargar PDF')]),
  route('GET','/admin/sellers',admin,'read','Directorio de asesores'),
  route('GET','/admin/analytics',admin,'read','Análisis y departamentos'),
  ...['catalogs','daily-results','cohorts'].map(x=>route('GET','/zascontrol/'+x,admin,'read','Indicadores gerenciales agregados')),
  route('GET','/admin/export\\.xls',admin,'read','Exportación Excel'),
  route('GET','/admin/r2-quota',admin,'read','Cuota de archivos'),
  route('GET','/admin/coverage/test',admin,'read','Prueba API cobertura'),
  route('GET','/admin/fcb/warehouses',admin,'read','Bodegas FCB'),
  route('GET','/admin/fcb/access',admin,'read','Permisos FCB'),
  route('POST','/admin/fcb/access',admin,'write','Configurar permisos FCB'),
  route('POST','/admin/examples/:id',admin,'write','Guardar ejemplo'),
  route('PATCH','/admin/cases/:id/control',admin,'write','Revisión humana y estados'),
  ...['quotes','bank-request','bank-approval-ocr','bank-approval','documents','finalize'].map(x=>route('POST','/admin/stage3/:id/'+x,admin,'write','Gestión bancaria y cierre')),
  route('DELETE','/admin/cases/:id/documents/:id',admin,'delete','Eliminar documento'),
  route('DELETE','/admin/cases/:id',admin,'delete','Eliminar expediente completo'),
  route('POST','/seller/register',admin,'manage_sellers','Registrar asesor')
];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
const fail=(status,code,error)=>json({ok:false,code,error},status);
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function digest(value){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))}
function equal(a,b){if(typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
const allowed=(op,identity)=>(op.role==='both'||op.role===identity.role)&&identity.scopes.includes(op.scope);
export async function handleIntegration(request,env,dispatch,helpers){
  try{
    if(!env.CREDIZAS_API_KEYS_JSON)return fail(503,'API_DISABLED','API de integración no configurada.');
    let keys;try{
      const raw=env.CREDIZAS_API_KEYS_JSON;
      const parsed=typeof raw==='string'?JSON.parse(raw):raw;
      keys=Array.isArray(parsed)?parsed:(parsed&&typeof parsed==='object'?[parsed]:[]);
      if(!keys.length||keys.length>200||keys.some(k=>!k||typeof k!=='object'||Array.isArray(k)||typeof k.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(k.sha256)))throw Error();
    }catch{return fail(503,'API_CONFIG','Configuración de integración inválida.');}
    const token=/^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization')||'')?.[1];
    if(!token)return fail(401,'INVALID_TOKEN','Bearer Token requerido.');
    const hash=await digest(token),matches=keys.filter(k=>k&&equal(hash,k.sha256));
    if(matches.length!==1)return fail(401,'INVALID_TOKEN','Credencial inválida.');
    const key=matches[0];
    if(key.enabled!==true||!['seller','admin'].includes(key.role)||!Array.isArray(key.scopes)||!key.id||(key.expires_at&&!(Date.parse(key.expires_at)>Date.now())))return fail(401,'INVALID_TOKEN','Credencial inactiva o vencida.');
    const identity={role:key.role,scopes:key.scopes.filter(s=>['read','write','delete','manage_sellers'].includes(s)),key_id:String(key.id)};
    if(key.role==='seller'){
      const ids=Array.isArray(key.seller_ids)?key.seller_ids:[];
      const selected=request.headers.get('x-credizas-seller-id')||(ids.length===1?ids[0]:'');
      if(!selected||!ids.includes(selected))return fail(403,'SELLER_FORBIDDEN','Selecciona un asesor autorizado.');
      const row=await helpers.getSeller(selected);
      if(!row?.id||row.active===false)return fail(403,'SELLER_FORBIDDEN','Asesor inactivo o inexistente.');
      identity.seller={id:row.id,name:row.name};
    }
    const url=new URL(request.url),path=url.pathname.slice('/api/v1'.length);
    const op=operations.find(o=>o.method===request.method&&o.regex.test(path));
    if(!op)return fail(404,'UNKNOWN_OPERATION','Operación no disponible en API v1.');
    if(!allowed(op,identity))return fail(403,'SCOPE_FORBIDDEN','Operación no autorizada para esta credencial.');
    if(op.scope==='delete'&&request.headers.get('x-credizas-confirm-delete')!=='CONFIRMAR')return fail(400,'CONFIRM_DELETE','Confirma explícitamente la eliminación definitiva.');
    if(path==='/me')return json({ok:true,...identity});
    if(path==='/operations')return json({ok:true,version:'1',operations:operations.filter(o=>allowed(o,identity)).map(({regex,...o})=>({...o,path:o.path.replace('\\.','.')}))});
    if(path.startsWith('/zascontrol/'))return await helpers.zascontrol(url,path);
    if(path==='/rules')return json(helpers.rules());
    if(path==='/estimate')return helpers.estimate(url);
    if(path==='/cases'){try{return await helpers.listCases(url,identity)}catch{const res=fail(503,'TEMPORARY_SERVICE_FAILURE','No se pudo completar el listado. Reintenta más tarde.');res.headers.set('retry-after','60');return res}}
    if(request.method==='GET'&&/^\/cases\/[A-Za-z0-9_-]+$/.test(path))return await helpers.getCase(path.split('/')[2],identity);
    // Do not expose arbitrary routes or mix a browser session with API authority.
    const target=new URL(request.url);target.pathname='/api'+path;
    const headers=new Headers();for(const h of ['content-type','accept','content-length']){const v=request.headers.get(h);if(v)headers.set(h,v)}
    const init={method:request.method,headers};if(!['GET','HEAD'].includes(request.method)){init.body=request.body;init.duplex='half'}
    const internal=new Request(target,init);identities.set(internal,identity);
    const response=await dispatch(internal,env);
    const out=new Headers(response.headers);out.delete('set-cookie');out.set('cache-control','private, no-store');out.set('x-content-type-options','nosniff');out.set('x-credizas-api-version','1');
    return new Response(response.body,{status:response.status,headers:out});
  }catch{return fail(500,'INTEGRATION_ERROR','No se pudo completar la operación. Consulta el expediente antes de reintentar.');}
}
