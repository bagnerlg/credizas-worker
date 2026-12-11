import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const binding=config.vars.CREDIZAS_API_KEYS_JSON;
const configured=Array.isArray(binding)?binding.find(k=>k.id==='zascontrol-admin-read'):binding;
assert.equal(config.keep_vars,true);assert.equal(config.name,'datosform');assert.equal(config.kv_namespaces[0].binding,'CREDIZAS_KV');assert.equal(config.r2_buckets[0].binding,'CREDIZAS_FILES');
assert.equal(configured.id,'zascontrol-admin-read');assert.equal(configured.role,'admin');assert.deepEqual(configured.scopes,['read']);assert.deepEqual(configured.seller_ids,[]);assert.equal(configured.enabled,true);assert.equal(configured.expires_at,'2027-12-11T21:28:09.5746830Z');assert.match(configured.sha256,/^[a-f0-9]{64}$/);
for(const name of ['ADMIN_USER','ADMIN_PASSWORD','ADMIN_SESSION_SECRET','FCB_API_USER','FCB_API_PASSWORD','OPENAI_API_KEY','ZASHOME_API_KEY'])assert(!Object.hasOwn(config.vars,name),name);
const token=randomBytes(32).toString('hex'),key={...configured,expires_at:new Date(Date.now()+86400000).toISOString(),sha256:createHash('sha256').update(token).digest('hex')};
const call=(binding,path='/me',method='GET',bearer=token)=>worker.fetch(new Request('https://credizas.test/api/v1'+path,{method,headers:{authorization:'Bearer '+bearer}}),{CREDIZAS_API_KEYS_JSON:binding});
for(const binding of [key,[key],JSON.stringify(key),JSON.stringify([key])]){
 const r=await call(binding);assert.equal(r.status,200);const j=await r.json();assert.equal(j.role,'admin');assert.deepEqual(j.scopes,['read']);assert.equal(j.key_id,configured.id);assert(!JSON.stringify(j).includes(key.sha256));
 assert.equal((await call(binding,'/admin/cases/test/control','PATCH')).status,403);assert.equal((await call(binding,'/admin/cases/test','DELETE')).status,403);assert.equal((await call(binding,'/seller/register','POST')).status,403);
 const ops=await (await call(binding,'/operations')).json();assert(ops.operations.length>0);assert(ops.operations.every(o=>o.scope==='read'));
}
for(const invalid of [{...key,enabled:false},{...key,expires_at:'2020-01-01T00:00:00Z'},{...key,expires_at:'invalid'},[key,key]])assert.equal((await call(invalid)).status,401);
for(const invalid of [[],{},'bad',true,{sha256:'not-a-hash'}])assert.equal((await call(invalid)).status,503);
assert.equal((await call(undefined)).status,503);assert.equal((await call(key,'/me','GET','0'.repeat(64))).status,401);
console.log('V23.18: bindings JSON, formato histórico, permisos, vencimiento y configuración OK');
