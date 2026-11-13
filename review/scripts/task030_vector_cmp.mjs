import { readFileSync } from 'node:fs';
const all = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const mine = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const hits = all.filter(v => v.mode===0 && v.kem_id===16 && v.kdf_id===1 && v.aead_id===2);
console.log('matching entries', hits.length);
const o = hits[0];
const keys = Object.keys(mine).filter(k => !['source','encryptions'].includes(k));
let bad = 0;
for (const k of keys) if (JSON.stringify(o[k]) !== JSON.stringify(mine[k])) { bad++; console.log('DIFF', k); }
mine.encryptions.forEach((e,i) => { if (JSON.stringify(e) !== JSON.stringify(o.encryptions[i])) { bad++; console.log('DIFF enc', i); } });
console.log('fields compared', keys.length, 'encryptions', mine.encryptions.length, 'of', o.encryptions.length, 'diffs', bad);
