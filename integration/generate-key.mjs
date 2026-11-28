// Run locally. Never commit the printed token, or share it with a browser.
import {randomBytes,createHash} from 'node:crypto';
const [id,role,scopesArg,idsArg='']=process.argv.slice(2);
const scopes=(scopesArg||'').split(',').filter(Boolean),seller_ids=idsArg.split(',').filter(Boolean);
if(!id||!['seller','admin'].includes(role)||!scopes.length||scopes.some(x=>!['read','write','delete','manage_sellers'].includes(x))||(role==='seller'&&(!seller_ids.length||scopes.some(x=>!['read','write'].includes(x))))){console.error('Uso: node integration/generate-key.mjs ID seller read,write ID_ASESOR[,OTRO_ID] | ID admin read[,write,delete,manage_sellers]');process.exit(1)}
const token=randomBytes(32).toString('hex');
console.log('TOKEN (solo backend consumidor):\n'+token+'\n\nEntrada para CREDIZAS_API_KEYS_JSON (añadir al arreglo sin perder claves existentes):\n'+JSON.stringify({id,role,scopes,seller_ids,enabled:true,sha256:createHash('sha256').update(token).digest('hex')},null,2));
