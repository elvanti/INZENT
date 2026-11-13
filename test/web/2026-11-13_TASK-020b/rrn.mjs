import fs from 'node:fs';
const src = fs.readFileSync('check.mjs', 'utf8');
// 재사용: 360 뷰포트만, 상품명 줄과 담보명 줄에 주민번호 삽입
let s = src.replace("[[360, 800, true], [430, 932, true], [1280, 900, false]]", "[[360, 800, true]]").replace(/9448/, '9449')
 .replace("document.getElementById('policy-text').value + '\\\\n피보험자 주민번호 900101-1234567 / 연락처 010-1234-5678'", "document.getElementById('policy-text').value.replace('(무) KB 5.10.10','(무) 홍길동 900101-1234567 KB 5.10.10').replace('가족일상생활배상책임Ⅱ','가족일상생활배상책임Ⅱ 900101-1234567')")
 .replace(/\$\{w\}-\$\{nm\}\.png/, '${w}-rrn-${nm}.png');
fs.writeFileSync('rrn-run.mjs', s);
