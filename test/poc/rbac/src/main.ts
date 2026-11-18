// 권한 매트릭스 PoC. 판정은 모두 packages/shared/src/rbac 엔진이 한다.
import {
  PLATFORM_ROLES,
  RBAC_PERMISSIONS,
  RBAC_PERMISSION_NAMES,
  TENANT_ROLES,
  authorizeRole,
  isSupportGrantActive,
  roleCan,
  supportCan,
  type SupportAccessGrant,
} from '@bozone/shared';
import './base.css';
import './styles.css';

const ROLES = [...TENANT_ROLES, ...PLATFORM_ROLES];
const ROLE_LABELS: Record<string, string> = {
  owner: '소유자',
  admin: '관리자',
  planner: '설계사',
  assistant: '작성 보조',
  operator: '운영자',
  support: '지원',
};
const REASONS: Record<string, string> = {
  unknown_role: '모르는 역할',
  unknown_permission: '모르는 권한',
  not_permitted: '권한 없음',
  mfa_required: 'MFA 필요(최근 인증 후 다시)',
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>권한 매트릭스</h1>
    <p class="p-warn">역할 → 권한 표(ref.role_permission 시드 원본)와 인가 판정. 역할 구성은 제안이며 확정 전입니다.</p>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>판정해 보기</h2>
      <div class="p-form">
        <select id="role">${ROLES.map((r) => `<option value="${r}">${ROLE_LABELS[r]} (${r})</option>`).join('')}</select>
        <select id="perm">${RBAC_PERMISSION_NAMES.map((p) => `<option value="${p}">${esc(RBAC_PERMISSIONS[p].label)} (${p})</option>`).join('')}</select>
        <label><input id="mfa" type="checkbox" /> 최근 MFA 인증함</label>
      </div>
      <div id="decision" class="p-result"></div>
    </section>
    <section class="p-card"><h2>대리 접속(지원팀)</h2>
      <p class="p-muted">테넌트 t1 소유자가 지원 직원 s1에게 2026-11-18 09:00~18:00 승인.</p>
      <div class="p-form">
        <label>지금 <input id="gNow" value="2026-11-18T12:00" /></label>
        <label><input id="gRevoked" type="checkbox" /> 11:00에 철회</label>
      </div>
      <div id="grantResult" class="p-result"></div>
      <div id="grantSensitive" class="p-muted"></div>
    </section>
    <section class="p-card"><h2>역할 × 권한</h2>
      <p class="p-muted"><span class="p-badge bad">민감</span> 복호화·평문 반출 <span class="p-badge warn">MFA</span> 최근 인증 필요</p>
      <div class="p-scroll"><table id="matrix" class="p-table">
        <thead><tr><th>권한</th>${ROLES.map((r) => `<th>${ROLE_LABELS[r]}</th>`).join('')}</tr></thead>
        <tbody>${RBAC_PERMISSION_NAMES.map((p) => {
          const info = RBAC_PERMISSIONS[p];
          return `<tr data-perm="${p}"><td>${esc(info.label)}<div class="p-muted">${p}
            ${info.sensitive ? '<span class="p-badge bad">민감</span>' : ''}${info.mfa ? ' <span class="p-badge warn">MFA</span>' : ''}</div></td>
            ${ROLES.map((r) => `<td data-role="${r}" class="rb-cell ${roleCan(r, p) ? 'yes' : ''}">${roleCan(r, p) ? '✓' : '–'}</td>`).join('')}</tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
  </main>`;

function decide() {
  const d = authorizeRole({
    role: $<HTMLSelectElement>('role').value,
    permission: $<HTMLSelectElement>('perm').value,
    mfaFresh: $<HTMLInputElement>('mfa').checked,
  });
  $('decision').innerHTML = d.allowed
    ? '<span class="p-badge ok">허용</span>'
    : `<span class="p-badge bad">거부</span> ${REASONS[d.reason]}`;
}

function grant() {
  const g: SupportAccessGrant = {
    id: 'g1',
    tenantId: 't1',
    staffUserId: 's1',
    approvedBy: 'owner-1',
    reason: '엑셀 등록 오류 문의',
    startsAt: '2026-11-18T09:00',
    expiresAt: '2026-11-18T18:00',
    revokedAt: $<HTMLInputElement>('gRevoked').checked ? '2026-11-18T11:00' : null,
  };
  const ctx = { tenantId: 't1', staffUserId: 's1', now: $<HTMLInputElement>('gNow').value };
  let active: boolean;
  try {
    active = isSupportGrantActive(g, ctx);
  } catch {
    $('grantResult').innerHTML = '<span class="p-badge bad">시각을 읽을 수 없음</span>';
    return;
  }
  $('grantResult').innerHTML = active
    ? '<span class="p-badge ok">유효</span> 테넌트 비민감 조회 가능'
    : '<span class="p-badge bad">무효</span> 테넌트 데이터 접근 불가';
  $('grantSensitive').textContent =
    `주민번호 열람: ${supportCan('support', 'customer.sensitive.read', [g], ctx) ? '가능' : '불가'} · 청구 수정: ${supportCan('support', 'claim.write', [g], ctx) ? '가능' : '불가'}`;
}

for (const id of ['role', 'perm', 'mfa']) $(id).addEventListener('change', decide);
for (const id of ['gNow', 'gRevoked']) {
  $(id).addEventListener('input', grant);
  $(id).addEventListener('change', grant);
}
decide();
grant();
