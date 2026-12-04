// Node 22 ↔ 실제 Chrome(WebCrypto) 교차 복호화 확인. CI 에 넣지 않는다(로컬 수동 실행).
//   pnpm --filter @inzent/crypto-core test:chrome
//   CHROME=/path/to/chrome 로 바꿀 수 있다(기본: macOS Google Chrome).
// 흐름: (1) Node 가 src 로 봉투·래핑본 생성 (2) Chrome 이 골든 + Node 봉투 복호화, 자체 봉투 생성
//       (3) Node 가 Chrome 봉투 복호화. 키는 테스트 전용 고정 ikm 기기 키(golden-envelope-v1.json).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, runnerImport } from 'vite';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const pkg = fileURLToPath(new URL('..', import.meta.url));
const g = JSON.parse(readFileSync(join(pkg, 'test/vectors/golden-envelope-v1.json'), 'utf8'));
const hex = (b) => Buffer.from(b).toString('hex');
const unhex = (h) => new Uint8Array(Buffer.from(h, 'hex'));
const viteBase = { root: pkg, configFile: false, logLevel: 'silent' };

const { module: cc } = await runnerImport(join(pkg, 'src/index.ts'), viteBase);
const { module: helpers } = await runnerImport(join(pkg, 'test/helpers.ts'), viteBase);

// (1) Node 에서 새 봉투
const nodePlain = 'node -> chrome ' + new Date().toISOString();
const nodeTenant = crypto.randomUUID();
const nodeDek = await cc.createDataKey(crypto.randomUUID());
const nodeEnvelope = await cc.encryptField(
  nodeDek,
  { tenantId: nodeTenant, fieldTypeId: 2 },
  new TextEncoder().encode(nodePlain),
);
const nodeWrap = await cc.wrapDek(
  nodeDek,
  { deviceKeyId: g.deviceKeyId, alg: g.wrap.alg, publicKey: unhex(g.recipientPublicKey) },
  { tenantId: nodeTenant },
);
const browserPlain = 'chrome -> node ' + new Date().toISOString();
const input = {
  recipientIkm: g.recipientIkm,
  recipientPublicKey: g.recipientPublicKey,
  deviceKeyId: g.deviceKeyId,
  browserPlaintext: hex(new TextEncoder().encode(browserPlain)),
  cases: {
    golden: {
      tenantId: g.tenantId,
      dataKeyId: g.dataKeyId,
      fieldTypeId: g.fieldTypeId,
      wrap: g.wrap,
      envelope: g.envelope,
    },
    node: {
      tenantId: nodeTenant,
      dataKeyId: nodeDek.id,
      fieldTypeId: 2,
      wrap: { alg: nodeWrap.alg, enc: hex(nodeWrap.enc), wrappedDek: hex(nodeWrap.wrappedDek) },
      envelope: hex(nodeEnvelope),
    },
  },
};

// (2) 페이지 번들 + 로컬 서버(127.0.0.1 = secure context) + headless Chrome
const out = await build({
  ...viteBase,
  build: {
    write: false,
    minify: false,
    lib: {
      entry: join(pkg, 'scripts/chrome-page.ts'),
      formats: ['iife'],
      name: 'bzChromePage',
      fileName: () => 'page.js',
    },
    rolldownOptions: { external: ['crypto'] },
  },
});
const bundle = [out].flat()[0].output[0].code;
const html = `<!doctype html><meta charset="utf-8"><script>window.__INPUT__=${JSON.stringify(input)}</script><script src="/page.js"></script>`;

const profile = mkdtempSync(join(tmpdir(), 'bz-chrome-'));
let chrome;
const result = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout: Chrome 결과 없음(30s)')), 30_000);
  const server = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html);
    if (req.url === '/page.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(bundle);
    if (req.url === '/result' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.writeHead(204).end();
        clearTimeout(timer);
        server.close();
        resolve(JSON.parse(body));
      });
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, url], {
      stdio: 'ignore',
    });
    chrome.on('error', reject);
  });
}).finally(() => {
  chrome?.kill();
  setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500);
});

// (3) 판정
const checks = [];
const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
check('chrome 실행 성공', result.ok);
if (result.ok) {
  check('chrome: 골든 봉투 복호화', result.decrypted.golden === g.plaintext);
  check('chrome: Node 생성 봉투 복호화', result.decrypted.node === hex(new TextEncoder().encode(nodePlain)));
  check('chrome: 개인키 extractable=false', result.privateKeyExtractable === false);
  check('chrome: 개인키 export 거부', result.privateExport.startsWith('rejected:'));
  const keyPair = await helpers.deriveTestDevice(g.recipientIkm);
  const b = result.browserCase;
  const dek = await cc.unwrapDek(
    { alg: b.wrap.alg, enc: unhex(b.wrap.enc), wrappedDek: unhex(b.wrap.wrappedDek) },
    { deviceKeyId: g.deviceKeyId, keyPair },
    { tenantId: b.tenantId, dataKeyId: b.dataKeyId },
  );
  const pt = await cc.decryptField(dek, b, unhex(b.envelope));
  check('node: Chrome 생성 봉투 복호화', new TextDecoder().decode(pt) === browserPlain);
  // TASK-032 포트
  check('chrome: 포트(인메모리 키스토어) 자기 복호화', result.portSelf === input.browserPlaintext);
  const port = cc.createFieldCrypto({ loadDevice: async () => ({ deviceKeyId: g.deviceKeyId, keyPair }) });
  const pc = result.portCase;
  const portPt = await port.decryptField({
    tenantId: pc.tenantId,
    fieldType: 'rrn',
    envelope: unhex(pc.envelope),
    wrap: { ...pc.wrap, enc: unhex(pc.wrap.enc), wrappedDek: unhex(pc.wrap.wrappedDek) },
  });
  check('node: Chrome 포트가 만든 봉투를 Node 포트로 복호화', new TextDecoder().decode(portPt) === browserPlain);
}
console.log(`Node ${process.version} / ${result.userAgent ?? '(no ua)'}`);
if (!result.ok) console.log('chrome error code:', result.error);
if (result.privateExport) console.log('chrome private export:', result.privateExport);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
