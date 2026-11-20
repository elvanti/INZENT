// 폰트 3종 준비: 원본 VF를 커밋 고정 URL에서 받아 SHA-256 검증 후, 파생본 2종을 make 스크립트로 생성.
// 사용: npm run fonts   (Node 22 내장 fetch, 의존성 없음). 파생본에는 fonttools 필요(VENV 환경변수, 기본 /tmp/venv 또는 시스템 python3).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHA = '4efc2774c63917927efe769ca845def6bd6debae'; // google/fonts "Noto Sans KR hotfix2 (#5532)"
const URL = `https://raw.githubusercontent.com/google/fonts/${SHA}/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf`;
const HASH = '194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252';
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const fonts = join(root, 'fonts');
const vf = join(fonts, 'NotoSansKR-VF.ttf');

mkdirSync(fonts, { recursive: true });
if (existsSync(vf) && sha256(readFileSync(vf)) === HASH) {
  console.log('VF: 이미 있음, 해시 일치 -> 건너뜀');
} else {
  console.log('VF: 다운로드', URL);
  const res = await fetch(URL);
  if (!res.ok) { console.error(`다운로드 실패: HTTP ${res.status}`); process.exit(1); }
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== HASH) { console.error(`SHA-256 불일치\n  기대 ${HASH}\n  실제 ${got}`); process.exit(1); }
  writeFileSync(vf, buf);
  console.log('VF: 저장·해시 검증 OK');
}

const venv = process.env.VENV || '/tmp/venv';
const hasVenv = existsSync(join(venv, 'bin', 'fonttools'));
const py = hasVenv ? join(venv, 'bin', 'python') : 'python3';
if (!hasVenv && spawnSync(py, ['-c', 'import fontTools'], { stdio: 'ignore' }).status !== 0) {
  console.error('fonttools가 없습니다. 설치:\n  python3 -m venv /tmp/venv && /tmp/venv/bin/pip install fonttools\n(다른 경로면 VENV=<경로> npm run fonts)');
  process.exit(2);
}
const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) { console.error(`실패: ${cmd} ${args.join(' ')}`); process.exit(r.status || 3); }
};
if (hasVenv) run('sh', ['scripts/make-static-font.sh'], { VENV: venv });
else run('python3', ['-m', 'fontTools.varLib.instancer', 'fonts/NotoSansKR-VF.ttf', 'wght=400', '-o', 'fonts/NotoSansKR-Regular-static.ttf']);
run(py, ['-I', 'scripts/make-ksx1001-font.py']);
console.log('완료: fonts/ 3종 준비됨');
