import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const body=src.slice(src.indexOf('function timingCaseReport('),src.indexOf('function timingDownload('));
const group=vm.runInNewContext(body+'\ntimingCaseReport');
const base={case_id:'a',customer:'Cliente ejemplo',seller:'Asesor',phase:'bankpdf',late:null,open:false,status:'Sin fechas suficientes',start_at:null,end_at:null,deadline_at:null,delay_hours:null};
// Reproduce 11 lines for one case, including unknown, interrupted and dated fragments.
const rows=Array.from({length:11},(_,i)=>({...base,phase:i===1?'offer':'bankpdf',status:[3,7,10].includes(i)?'Interrumpida':'Sin fechas suficientes',start_at:[1,4,8].includes(i)?`2026-12-${i+10}T16:00:00Z`:null}));
let out=group(rows);assert.equal(out.length,1);assert.equal(out[0].rows.length,11);assert.equal(out[0].stages[2].total,10);assert.equal(out[0].stages[1].selected,null);assert.equal(out[0].stages[2].selected.delay_hours,null);assert.match(out[0].notes,/10 turnos/);assert.equal(out[0].attention,'Revisar fechas');
// Same name, different expediente: never merge. Pending currently takes precedence over historical late.
const late={...base,phase:'offer',late:true,status:'Respondida tarde',delay_hours:17,start_at:'2026-12-10T20:00:00Z',end_at:'2026-12-12T07:00:00Z'};
const pending={...late,late:false,open:true,status:'Pendiente a tiempo',delay_hours:0,end_at:null,start_at:'2026-12-16T20:00:00Z'};
out=group([late,pending,{...late,case_id:'b'}]);assert.equal(out.length,2);const a=out.find(x=>x.case_id==='a');assert.equal(a.stages[0].selected.status,'Pendiente a tiempo');assert.equal(a.stages[0].max_delay,17);assert.match(a.notes,/1 con atraso \(máx. 17 h\)/);assert.equal(a.attention,'Atraso registrado');
const overdue={...pending,phase:'bankpdf',late:true,status:'Pendiente atrasada',delay_hours:4};out=group([late,pending,overdue]);assert.equal(out[0].attention,'Pendiente atrasada');assert.equal(out[0].stages[2].selected.delay_hours,4);
assert.equal(group([{...base,case_id:''},{...base,case_id:''}]).length,2);
console.log('V23.24 OK: one case per ID, 11 turns preserved, same names separate, pending prioritized, historical delay retained, unknown not zero.');
