// 비대면 서명 링크 PoC. 판정은 모두 packages/shared/src/signing-links 엔진이 한다.
// 실제 서비스에서는 토큰 원문이 문자 링크에만 있고 서버는 해시만 가진다. 이 화면은 흉내를 위해 메모리에 원문을 들고 있다.
import {
  SIGNING_LINK_REASON_MESSAGES,
  SIGNING_LINK_STATUS_LABELS,
  effectiveSigningLinkStatus,
  generateSigningToken,
  matchesSigningToken,
  openSigningLink,
  planSigningLink,
  planSigningLinkResend,
  revokeSigningLink,
  submitSigningLink,
  verifySigningSecondFactor,
  type SigningLink,
  type SigningLinkReason,
} from '@bozone/shared';
import './styles.css';

const CUSTOMER = { name: '김민준', birthDate: '1985-03-07', phoneLast4: '5678' };
const CLAIM = 'CL-2026-0007';
const ROLE_LABELS: Record<string, string> = { insured: '피보험자', contractor: '계약자', beneficiary: '수익자' };

let clock = Date.parse('2026-11-18T10:00:00+09:00');
let links: SigningLink[] = [];
const tokens = new Map<string, { current: string; previous: string | null }>();
let customerTokenHash: string | null = null;
let customerLink: SigningLink | null = null;
let verified = false;
let seq = 0;

const nowIso = () => new Date(clock).toISOString();
const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ko-KR', {
        timeZone: 'Asia/Seoul',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';
const msg = (r: SigningLinkReason) => SIGNING_LINK_REASON_MESSAGES[r];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const replace = (l: SigningLink) => {
  links = links.map((x) => (x.id === l.id ? l : x));
};

document.getElementById('app')!.innerHTML = `
  <header class="sl-header"><div class="sl-wrap">
    <h1>비대면 서명 링크</h1>
    <p class="sl-warn">가상 데이터입니다. 고객 ${CUSTOMER.name}(생년월일 850307, 휴대폰 뒷자리 5678). 시계는 버튼으로 넘깁니다.</p>
    <div class="sl-clock">지금 <strong id="now"></strong>
      <button id="tick1h" type="button" class="sl-btn sm">+1시간</button>
      <button id="tick3d" type="button" class="sl-btn sm">+3일</button></div>
  </div></header>
  <main class="sl-wrap sl-layout">
    <section class="sl-card"><h2>설계사 · 청구 ${CLAIM}</h2>
      <div class="sl-form">
        <span>서명할 사람</span>
        ${Object.entries(ROLE_LABELS)
          .map(
            ([v, l]) =>
              `<label class="sl-check"><input type="checkbox" class="sl-role" value="${v}" ${v === 'insured' ? 'checked' : ''}/> ${l}</label>`,
          )
          .join('')}
      </div>
      <div class="sl-form">
        <label class="sl-check"><input id="phoneMode" type="checkbox" /> 휴대폰 뒷자리도 확인</label>
        <input id="phone" inputmode="numeric" maxlength="4" placeholder="뒷자리 4개" value="5678" />
        <button id="createBtn" type="button" class="sl-btn">링크 보내기</button>
      </div>
      <p id="plannerMsg" class="sl-msg"></p>
      <ol id="links" class="sl-list"></ol>
    </section>
    <section class="sl-card" id="customer"><h2>고객 화면</h2>
      <p class="sl-muted">설계사 목록의 '고객이 열기'를 누르면 고객이 문자 링크를 연 것으로 칩니다.</p>
      <button id="openOld" type="button" class="sl-btn sm">옛 문자 링크로 열기</button>
      <div id="customerBody"></div>
      <p id="customerMsg" class="sl-msg"></p>
    </section>
  </main>`;

function renderLinks() {
  $('now').textContent = fmt(nowIso());
  $('links').innerHTML = links
    .map((l) => {
      const s = effectiveSigningLinkStatus(l, nowIso());
      const label = s === 'invalid_row' ? '오류' : SIGNING_LINK_STATUS_LABELS[s];
      return `<li class="sl-row" data-id="${l.id}">
        <div><span class="sl-status st-${s}">${label}</span> <span class="sl-muted">${l.roles.map((r) => ROLE_LABELS[r] ?? r).join('·')}</span></div>
        <div class="sl-meta"><span class="sl-sent">발송 ${l.sentCount}회</span> · <span class="sl-attempts">확인 실패 ${l.attempts}/${l.maxAttempts}</span> · 만료 ${fmt(l.expiresAt)}</div>
        <div class="sl-actions">
          <button type="button" class="sl-btn sm sl-open-customer">고객이 열기</button>
          <button type="button" class="sl-btn sm sl-resend">재발송</button>
          <button type="button" class="sl-btn sm sl-revoke">회수</button>
        </div></li>`;
    })
    .join('');
}

function renderCustomer() {
  const body = $('customerBody');
  if (!customerLink) {
    body.innerHTML = '';
    return;
  }
  const withPhone = customerLink.secondFactor === 'birth_date+phone_last4';
  body.innerHTML = `
    <p>${CUSTOMER.name} 님, 보험금 청구 서류에 서명해 주세요.</p>
    <div class="sl-form">
      <input id="birth" inputmode="numeric" placeholder="생년월일 6자리 (예: 850307)" />
      ${withPhone ? '<input id="phoneIn" inputmode="numeric" maxlength="4" placeholder="휴대폰 뒷자리 4개" />' : ''}
      <button id="verifyBtn" type="button" class="sl-btn">확인</button>
    </div>
    <button id="submitBtn" type="button" class="sl-btn" ${verified ? '' : 'disabled'}>서명·서류 제출</button>`;
}

async function customerOpen(token: string) {
  verified = false;
  customerLink = null;
  let found: SigningLink | undefined;
  for (const l of links) if (await matchesSigningToken(token, l.tokenHash)) found = l;
  if (!found) {
    $('customerMsg').textContent = '유효하지 않은 링크입니다. 가장 최근에 받은 링크를 여세요.';
    renderAll();
    return;
  }
  const r = openSigningLink(found, nowIso());
  if (!r.ok) {
    $('customerMsg').textContent = msg(r.reason);
    renderAll();
    return;
  }
  replace(r.link);
  customerLink = r.link;
  customerTokenHash = found.tokenHash;
  $('customerMsg').textContent = '본인 확인 후 제출할 수 있습니다.';
  renderAll();
}

function renderAll() {
  if (customerLink) customerLink = links.find((l) => l.id === customerLink!.id) ?? null;
  renderLinks();
  renderCustomer();
}

document.addEventListener('click', async (e) => {
  const el = e.target as HTMLElement;
  const row = el.closest<HTMLElement>('.sl-row');
  const link = row ? links.find((l) => l.id === row.dataset.id) : undefined;

  if (el.id === 'tick1h' || el.id === 'tick3d') {
    clock += el.id === 'tick1h' ? 3_600_000 : 3 * 86_400_000;
    renderAll();
  } else if (el.id === 'createBtn') {
    const roles = [...document.querySelectorAll<HTMLInputElement>('.sl-role:checked')].map((i) => i.value);
    const phoneMode = $<HTMLInputElement>('phoneMode').checked;
    const { token, tokenHash } = await generateSigningToken();
    seq += 1;
    const r = planSigningLink({
      id: `L${seq}`,
      claimId: CLAIM,
      roles,
      tokenHash,
      createdBy: 'planner-1',
      now: nowIso(),
      existing: links,
      secondFactor: phoneMode ? 'birth_date+phone_last4' : 'birth_date',
      recipientPhoneLast4: phoneMode ? $<HTMLInputElement>('phone').value : null,
    });
    if (!r.ok) {
      $('plannerMsg').textContent = msg(r.reason);
      return;
    }
    links = [...links, r.link];
    tokens.set(r.link.id, { current: token, previous: null });
    $('plannerMsg').textContent = '링크를 보냈습니다.';
    renderAll();
  } else if (link && el.classList.contains('sl-resend')) {
    const { token, tokenHash } = await generateSigningToken();
    const r = planSigningLinkResend(link, nowIso(), tokenHash);
    if (!r.ok) {
      $('plannerMsg').textContent = msg(r.reason);
      return;
    }
    replace(r.link);
    tokens.set(link.id, { current: token, previous: tokens.get(link.id)!.current });
    $('plannerMsg').textContent = '새 링크로 다시 보냈습니다. 이전 링크는 더 이상 열리지 않습니다.';
    renderAll();
  } else if (link && el.classList.contains('sl-revoke')) {
    const r = revokeSigningLink(link, nowIso());
    $('plannerMsg').textContent = r.ok ? '링크를 회수했습니다.' : msg(r.reason);
    if (r.ok) replace(r.link);
    renderAll();
  } else if (link && el.classList.contains('sl-open-customer')) {
    await customerOpen(tokens.get(link.id)!.current);
  } else if (el.id === 'openOld') {
    const prev = [...tokens.values()].reverse().find((t) => t.previous)?.previous;
    if (prev) await customerOpen(prev);
    else $('customerMsg').textContent = '재발송한 링크가 아직 없습니다.';
  } else if (el.id === 'verifyBtn' && customerLink) {
    const r = verifySigningSecondFactor(
      customerLink,
      {
        birthDate: $<HTMLInputElement>('birth').value,
        phoneLast4: document.querySelector<HTMLInputElement>('#phoneIn')?.value,
      },
      { birthDate: CUSTOMER.birthDate, phoneLast4: CUSTOMER.phoneLast4 },
      nowIso(),
    );
    replace(r.link);
    verified = r.ok;
    $('customerMsg').textContent = r.ok
      ? '본인 확인이 끝났습니다. 제출할 수 있습니다.'
      : r.reason === 'mismatch'
        ? `${msg('mismatch')} 남은 횟수 ${r.remaining}`
        : msg(r.reason);
    renderAll();
  } else if (el.id === 'submitBtn' && customerLink) {
    const r = submitSigningLink(customerLink, nowIso(), { verified, verifiedTokenHash: customerTokenHash ?? '' });
    $('customerMsg').textContent = r.ok ? '제출했습니다. 감사합니다.' : msg(r.reason);
    if (r.ok) replace(r.link);
    renderAll();
  }
});

renderAll();
