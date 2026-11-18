// 사용량 계량 PoC. 계량·집계·한도·청구서 판단은 모두 packages/shared/src/usage 엔진이 한다.
import {
  USAGE_KINDS,
  USAGE_KIND_LABELS,
  aggregateUsage,
  buildUsageRecord,
  checkUsageLimits,
  draftUsageInvoice,
  faxDeliveredUsage,
  faxRefundUsage,
  mergeUsageRecords,
  messageUsage,
  resolveUsageLimits,
  type UsageBuildResult,
  type UsageKind,
  type UsageRecord,
} from '@bozone/shared';
import './base.css';
import './styles.css';

const T = 'tenant-1';
const AT = '2026-11-18T10:00';
const PLAN = { monthlyPriceKrw: 29_900, included: { fax_page: 300, sms: 100 }, overagePriceKrw: {} };
const OVERRIDE = { sms: 10 }; // 계약형 덮어쓰기(시연용으로 작게)
let records: UsageRecord[] = [];
let smsSeq = 0;
let storageSeq = 0;
const logs: string[] = [];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>사용량 계량</h1>
    <p class="p-warn">가상 테넌트, 2026년 11월. 요금제: 월 29,900원, 팩스 300장·문자 100건 포함(계약 덮어쓰기로 문자 10건). 초과 단가는 사용량 과금 결정(N6) 전이라 비어 있습니다.</p>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>이벤트 넣기</h2>
      <div class="p-form">
        <button id="fax10" class="p-btn sm" type="button">팩스 전달 10장(R-1)</button>
        <button id="fax10again" class="p-btn sm" type="button">같은 알림 다시 옴(R-1)</button>
        <button id="faxRefund" class="p-btn sm" type="button">전송 실패 환불 4장</button>
        <button id="faxConflict" class="p-btn sm" type="button">R-1인데 12장으로 옴</button>
        <button id="sms" class="p-btn sm" type="button">문자 1건</button>
        <button id="storage" class="p-btn sm" type="button">저장 0.1 + 0.2 GB·일</button>
      </div>
      <ul id="log" class="um-log"></ul>
    </section>
    <section class="p-card"><h2>11월 집계·한도</h2>
      <div class="p-scroll"><table id="totals" class="p-table"></table></div>
      <div id="invoice" class="p-result"></div>
    </section>
  </main>`;

function ingest(results: UsageBuildResult[], label: string) {
  const ok = results.flatMap((r) => (r.ok ? [r.record] : []));
  const bad = results.filter((r) => !r.ok);
  const m = mergeUsageRecords(records, ok);
  records = [...records, ...m.added];
  logs.unshift(
    `${label}: 추가 ${m.added.length}` +
      (m.skipped ? ` · 건너뜀 ${m.skipped}(같은 알림)` : '') +
      (m.conflicts.length ? ` · 충돌 ${m.conflicts.length}(같은 키 다른 내용, 저장 안 함)` : '') +
      (bad.length ? ` · 오류 ${bad.length}` : ''),
  );
  render();
}

function render() {
  $('log').innerHTML = logs
    .slice(0, 6)
    .map((l) => `<li>${l}</li>`)
    .join('');
  const a = aggregateUsage(records, { tenantId: T, period: '2026-11-01' });
  const { limits } = resolveUsageLimits(PLAN.included, OVERRIDE);
  const net = Object.fromEntries(USAGE_KINDS.map((k) => [k, a.byKind[k].net])) as Record<UsageKind, number>;
  const lim = checkUsageLimits(net, limits);
  $('totals').innerHTML =
    `<thead><tr><th>종류</th><th>사용</th><th>환불</th><th>순사용량</th><th>한도</th><th>상태</th></tr></thead><tbody>${USAGE_KINDS.map(
      (k) => {
        const t = a.byKind[k];
        const l = lim[k];
        const state =
          l.limit === null
            ? '<span class="p-badge off">무제한</span>'
            : l.over
              ? '<span class="p-badge bad">초과</span>'
              : l.warn
                ? '<span class="p-badge warn">80% 경고</span>'
                : '<span class="p-badge ok">정상</span>';
        return `<tr data-kind="${k}"><td>${USAGE_KIND_LABELS[k].label}</td><td>${t.used}</td><td>${t.refunded}</td><td>${t.net} ${USAGE_KIND_LABELS[k].unit}</td><td>${l.limit ?? '-'}</td><td>${state}</td></tr>`;
      },
    ).join('')}</tbody>`;
  const inv = draftUsageInvoice({
    net,
    monthlyPriceKrw: PLAN.monthlyPriceKrw,
    limits,
    overagePriceKrw: PLAN.overagePriceKrw,
  });
  $('invoice').textContent =
    `청구서 초안: 공급가 ${won(inv.subtotalKrw)} + 부가세 ${won(inv.vatKrw)} = ${won(inv.totalKrw)}`;
}

document.addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).id;
  if (id === 'fax10' || id === 'fax10again')
    ingest([faxDeliveredUsage({ tenantId: T, receiptNo: 'R-1', pages: 10, occurredAt: AT })], '팩스 전달');
  else if (id === 'faxRefund')
    ingest([faxRefundUsage({ tenantId: T, receiptNo: 'R-1', pages: 4, occurredAt: AT, deliveredAt: AT })], '팩스 환불');
  else if (id === 'faxConflict')
    ingest([faxDeliveredUsage({ tenantId: T, receiptNo: 'R-1', pages: 12, occurredAt: AT })], '팩스 전달');
  else if (id === 'sms')
    ingest([messageUsage({ tenantId: T, channel: 'sms', dispatchId: `d${++smsSeq}`, occurredAt: AT })], '문자');
  else if (id === 'storage') {
    storageSeq += 1;
    ingest(
      [0.1, 0.2].map((qty, i) =>
        buildUsageRecord({
          tenantId: T,
          kind: 'storage_gb_day',
          qty,
          idempotencyKey: `storage:demo-${storageSeq}-${i}`,
          occurredAt: AT,
        }),
      ),
      '저장',
    );
  }
});
render();
