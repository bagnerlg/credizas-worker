import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const entries=config.vars.CREDIZAS_API_KEYS_JSON;
assert(Array.isArray(entries));assert.equal(entries.length,1);
assert.equal(entries[0].id,'zascontrol-admin-read');assert.deepEqual(entries[0].scopes,['read']);
const make=(id,scopes,extra={})=>{const token=randomBytes(32).toString('hex');return {token,key:{id,role:'admin',enabled:true,seller_ids:[],scopes,sha256:createHash('sha256').update(token).digest('hex'),...extra}}};
const a=make('test-control',['read']), b=make('test-operation',['read','write']), c=make('test-revoked',['read'],{enabled:false}), d=make('test-expired',['read'],{expires_at:'2020-01-01T00:00:00Z'});
const keys=[a.key,b.key,c.key,d.key];
const call=(binding,token,path='/me',method='GET')=>worker.fetch(new Request('https://credizas.test/api/v1'+path,{method,headers:{authorization:'Bearer '+token}}),{CREDIZAS_API_KEYS_JSON:binding});
for(const binding of [keys,JSON.stringify(keys)]){
 for(const {key,token} of [a,b]){const r=await call(binding,token);assert.equal(r.status,200);const j=await r.json();assert.equal(j.key_id,key.id);assert.deepEqual(j.scopes,key.scopes);assert(!JSON.stringify(j).includes(key.sha256));}
 const opsA=await (await call(binding,a.token,'/operations')).json(),opsB=await (await call(binding,b.token,'/operations')).json();
 assert(opsA.operations.every(o=>o.scope==='read'));assert(opsB.operations.some(o=>o.scope==='write'));assert(!opsB.operations.some(o=>o.scope==='delete'||o.scope==='manage_sellers'));
 assert.equal((await call(binding,a.token,'/admin/cases/test/control','PATCH')).status,403);
 for(const x of [c,d])assert.equal((await call(binding,x.token)).status,401);
 assert.equal((await call(binding,'0'.repeat(64))).status,401);
}
assert.equal((await call([a.key,a.key],a.token)).status,401);
for(const binding of [a.key,JSON.stringify(a.key)])assert.equal((await call(binding,a.token)).status,200);
console.log('V23.19: arreglo nativo y serializado, múltiples claves, permisos independientes y compatibilidad OK');
