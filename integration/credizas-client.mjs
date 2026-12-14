// Backend only. For Next.js keep this behind a Server Component / Route Handler.
export function createCrediZasClient({baseUrl,token,sellerId}){
  if(typeof window!=='undefined')throw new Error('Cliente exclusivo de servidor');
  const base=new URL(baseUrl);if(base.protocol!=='https:'||base.username||base.password)throw new Error('Se requiere URL HTTPS');
  if(!/^[a-f0-9]{64}$/.test(token||''))throw new Error('Token CrediZas inválido');
  async function request(path,{method='GET',query={},body,confirmDelete=false,signal}={}){
    if(!path.startsWith('/')||path.startsWith('//')||path.includes('..')||path.includes('\\'))throw new Error('Ruta inválida');
    const url=new URL('/api/v1'+path,base);if(url.origin!==base.origin||!url.pathname.startsWith('/api/v1/'))throw new Error('Ruta inválida');
    for(const [k,v] of Object.entries(query))if(v!==undefined&&v!==null&&v!=='')url.searchParams.set(k,String(v));
    const headers=new Headers({Authorization:'Bearer '+token,Accept:'application/json'});if(sellerId)headers.set('X-CrediZas-Seller-Id',sellerId);if(confirmDelete)headers.set('X-CrediZas-Confirm-Delete','CONFIRMAR');
    if(body!==undefined&&!(body instanceof FormData)&&!(body instanceof Blob)&&!(body instanceof ArrayBuffer)&&!ArrayBuffer.isView(body)){headers.set('content-type','application/json');body=JSON.stringify(body)}
    const res=await fetch(url,{method,headers,body,redirect:'manual',cache:'no-store',signal:signal||AbortSignal.timeout(120000)});
    if(!res.ok){const err=await res.json().catch(()=>({error:'Respuesta no disponible'}));throw Object.assign(new Error(err.error||'CrediZas HTTP '+res.status),{status:res.status,code:err.code,retryAfter:res.headers.get("retry-after")})}
    if(res.headers.get('content-type')?.includes('application/json')){const data=await res.json();if(data.ok===false)throw Object.assign(new Error(data.error||'Operación no completada'),{status:res.status});return data;}
    return res; // PDF, imagen o Excel: consumir body en backend.
  }
  const id=v=>encodeURIComponent(v);
  return {request,zascontrolCatalogs:query=>request('/zascontrol/catalogs',{query}),zascontrolDailyResults:query=>request('/zascontrol/daily-results',{query}),zascontrolCohorts:query=>request('/zascontrol/cohorts',{query}),me:()=>request('/me'),operations:()=>request('/operations'),case:idValue=>request('/cases/'+id(idValue)),list:query=>request('/cases',{query}),estimate:total=>request('/estimate',{query:{total}}),rules:()=>request('/rules'),submitStage1:body=>request('/stage1/submit',{method:'POST',body}),submitStage2:body=>request('/final/submit',{method:'POST',body}),sellerAction:(action,case_id,extra={})=>{if(!['no-answer','no-documents','resume','ratify','reject'].includes(action))throw new Error('Acción no admitida');return request('/stage3/'+action,{method:'POST',body:{...extra,case_id}})},adminState:(caseId,body)=>request('/admin/cases/'+id(caseId)+'/control',{method:'PATCH',body}),downloadDocument:(caseId,docId)=>request('/cases/'+id(caseId)+'/documents/'+id(docId))};
}
