import { findTexts } from './web/i18n/extract.mjs'; import fs from 'node:fs';
const out=new Map();const cmp=new Set();
for(const f of fs.readdirSync('web/src').filter(x=>/\.tsx?$/.test(x))){for(const t of findTexts(fs.readFileSync('web/src/'+f,'utf8'),f)){if(t.where==='compare'){cmp.add(t.text);continue}const sure=t.where==='jsx'||t.where[0]==='@';const k=t.text;if(!out.has(k))out.set(k,{sure:false,at:new Set()});const e=out.get(k);e.sure||=sure;e.at.add(f.replace(/\.tsx?/,'')+' '+t.where)}}
const likely=k=>/\s\p{L}/u.test(k.trim())||/^\p{Lu}\p{Ll}/u.test(k)||/[àèéìòù…’«]/.test(k);
const S=[...out].filter(([k,v])=>v.sure),M=[...out].filter(([k,v])=>!v.sure&&likely(k)),R=[...out].filter(([k,v])=>!v.sure&&!likely(k));
console.log(out.size,'sure',S.length,S.reduce((a,[k])=>a+k.length,0),'maybe',M.length,M.reduce((a,[k])=>a+k.length,0),'rest',R.length);
const d=process.argv[2];const w=(n,l)=>fs.writeFileSync(d+'/'+n,l.map(([k,v])=>JSON.stringify(k.slice(0,170))+'  ·'+[...v.at][0]).join('\n'));w('sure.txt',S);w('maybe.txt',M);fs.writeFileSync(d+'/rest.txt',R.map(([k])=>k).join('|'));
console.log('CONFRONTI',[...cmp].filter(k=>out.has(k)&&(out.get(k).sure||likely(k))));
