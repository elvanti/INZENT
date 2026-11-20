// 감사 로그 체인 PoC. 정규화·해시·검증은 모두 packages/shared/src/audit-chain 엔진이 한다.
import {
  AUDIT_GENESIS_HASH,
  appendAuditRow,
  auditCanonicalText,
  computeAuditRowHash,
  verifyAuditChain,
  type AuditAnchor,
  type AuditLogRow,
  type AuditRowFields,
} from '@bozone/shared';
import './base.css';
import './styles.css';

const TENANT = '11111111-2222-3333-4444-555555555555';
const USER = 'aaaaaaaa-0000-0000-0000-000000000001';
const EVENTS: Omit<AuditRowFields, 'chainSeq'>[] = [
  ['login', null, null, null],
  ['sensitive_fetch', 'customer', 'rrn', { count: 1 }],
  ['claim_send', 'claim', null, { targets: 2 }],
  ['sensitive_fetch', 'customer', 'account', { count: 1 }],
  ['device_approve', 'device', null, null],
  ['logout', null, null, null],
].map(([action, entityType, field, meta], i) => ({
  chainId: TENANT,
  tenantId: TENANT,
  actorType: 'user' as const,
  actorId: USER,
  action: action as string,
  entityType: entityType as string | null,
  entityId: entityType ? `bbbbbbbb-0000-0000-0000-00000000000${i}` : null,
  field: field as string | null,
  purpose: null,
  requestId: null,
  ip: '203.0.113.7',
  userAgent: 'Mozilla/5.0',
  credentialIdHex: null,
  meta: meta as AuditRowFields['meta'],
  at: `2026-11-18T0${i}:00:00.000123Z`,
}));

let original: AuditLogRow[] = [];
let rows: AuditLogRow[] = [];
let anchors: AuditAnchor[] = [];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function build(transform: (f: Omit<AuditRowFields, 'chainSeq'>) => Omit<AuditRowFields, 'chainSeq'> = (f) => f) {
  const out: AuditLogRow[] = [];
  let head = { lastSeq: 0, lastHash: AUDIT_GENESIS_HASH };
  for (const e of EVENTS) {
    const r = await appendAuditRow(head, transform(e));
    out.push(r);
    head = { lastSeq: r.chainSeq, lastHash: r.rowHash };
  }
  return out;
}

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>감사 로그 체인</h1>
    <p class="p-warn">가상 기록 6건. 각 행의 해시는 앞 행 해시 + 이 행 내용으로 계산합니다(DB 함수 audit.append와 같은 바이트). 4번 행 해시는 하루 한 번 외부 앵커에 고정됐다고 가정합니다.</p>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>변조해 보기</h2>
      <div class="p-form">
        <button id="tamper" class="p-btn sm" type="button">3번 행 내용 고치기</button>
        <button id="delete" class="p-btn sm" type="button">3번 행 지우기</button>
        <button id="forge" class="p-btn sm" type="button">3번 행 + 해시까지 고치기</button>
        <button id="rewrite" class="p-btn sm" type="button">체인 전체 다시 쓰기</button>
        <button id="reset" class="p-btn" type="button">되돌리기</button>
      </div>
      <div id="verify" class="p-result"></div>
    </section>
    <section class="p-card"><h2>기록</h2>
      <div class="p-scroll"><table id="rows" class="p-table"></table></div>
      <h3 class="ac-h3">1번 행 정규화 문자열</h3>
      <pre id="canon" class="ac-pre"></pre>
    </section>
  </main>`;

async function render() {
  const r = await verifyAuditChain(rows, { chainId: TENANT, anchors });
  $('verify').innerHTML = r.ok
    ? `<span class="p-badge ok">정상</span> ${r.checked}건 모두 이어지고 앵커와 일치합니다.`
    : `<span class="p-badge bad">이상</span> ${r.problems.map((p) => `${p.seq}번: ${p.message}${p.code.startsWith('anchor') ? ' (앵커)' : ''}`).join(' · ')}`;
  $('rows').innerHTML =
    `<thead><tr><th>#</th><th>동작</th><th>대상</th><th>앞 해시</th><th>이 행 해시</th></tr></thead><tbody>${rows
      .map(
        (x) =>
          `<tr><td>${x.chainSeq}</td><td>${x.action}</td><td>${[x.entityType, x.field].filter(Boolean).join('.') || '-'}</td><td class="ac-hash">${x.prevHash.slice(0, 10)}…</td><td class="ac-hash">${x.rowHash.slice(0, 10)}…</td></tr>`,
      )
      .join('')}</tbody>`;
  $('canon').textContent = rows[0] ? auditCanonicalText(rows[0]) : '';
}

document.addEventListener('click', async (e) => {
  const id = (e.target as HTMLElement).id;
  if (id === 'reset') rows = original.map((r) => ({ ...r }));
  else if (id === 'tamper') rows = original.map((r) => (r.chainSeq === 3 ? { ...r, field: 'rrn' } : r));
  else if (id === 'delete') rows = original.filter((r) => r.chainSeq !== 3);
  else if (id === 'forge') {
    const forged = { ...original[2]!, field: 'rrn' };
    forged.rowHash = await computeAuditRowHash(forged.prevHash, forged);
    rows = original.map((r) => (r.chainSeq === 3 ? forged : r));
  } else if (id === 'rewrite')
    rows = await build((f) => (f.action === 'claim_send' ? { ...f, meta: { targets: 3 } } : f));
  else return;
  await render();
});

original = await build();
rows = original.map((r) => ({ ...r }));
anchors = [{ chainId: TENANT, chainSeq: 4, rowHash: original[3]!.rowHash }];
await render();
