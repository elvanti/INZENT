// 문자 작성 PoC 화면. 치환·길이·종류·광고 규칙·수신자 거르기·예약 판단은 모두 packages/shared/src/messaging 엔진이 한다.
import {
  MESSAGE_AD_ISSUE_LABELS,
  MESSAGE_KIND_LABELS,
  MESSAGE_SKIP_LABELS,
  buildMessageBatch,
  checkMessageImage,
  checkMessageReservation,
  classifyMessage,
  deferMessageOutOfNight,
  formatMessagePhone,
  nextMessageRepeats,
  type MessageRepeatMonths,
  type MessageReservation,
  type MessageReserveIssue,
  type MessageTemplate,
} from '@bozone/shared';
import { NOW, OPT_OUT_NUMBER, presets, recipients, sender } from './demo-data';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const val = (id: string) => $<HTMLInputElement>(id).value;
const checked = (id: string) => $<HTMLInputElement>(id).checked;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const pad = (n: number) => String(n).padStart(2, '0');
const LINK = 'https://example.test/w/hanseolgye';
/** 가상 그림(점검용). */
const DEMO_IMAGE = { type: 'image/jpeg', size: 180 * 1024, width: 1200, height: 900 };

const RESERVE_LABELS: Record<MessageReserveIssue, string> = {
  invalid_time: '시각이 올바르지 않음',
  minute_step: '분은 5분 단위',
  too_soon: '지금부터 10분 뒤 이후로 잡아 주세요',
  too_far: '1년 안으로 잡아 주세요',
  invalid_day: '날이 올바르지 않음',
  invalid_repeat: '주기가 올바르지 않음',
};
const LENGTH_LABELS: Record<string, string> = {
  empty: '본문이 비어 있음',
  too_long: '2,000바이트를 넘어 보낼 수 없음',
  title_too_long: '제목이 40바이트를 넘음',
  unsafe_chars: '휴대폰에서 깨질 수 있는 글자',
};

const selected = new Set(recipients.map((r) => r.id));

function fillSelect(id: string, values: number[], selectedValue: number) {
  $(id).innerHTML = values.map((v) => `<option value="${v}" ${v === selectedValue ? 'selected' : ''}>${pad(v)}</option>`).join('');
}
fillSelect('onceHour', [...Array(24).keys()], 10);
fillSelect('onceMinute', [...Array(12).keys()].map((i) => i * 5), 0);
fillSelect('repeatDay', [...Array(31).keys()].map((i) => i + 1), 1);
fillSelect('repeatHour', [...Array(24).keys()], 9);
fillSelect('repeatMinute', [...Array(12).keys()].map((i) => i * 5), 0);

function applyPreset(key: string) {
  const p = presets.find((x) => x.key === key)!;
  $<HTMLTextAreaElement>('polite').value = p.template.polite;
  $<HTMLTextAreaElement>('casual').value = p.template.casual ?? '';
  $<HTMLInputElement>('title').value = p.template.title ?? '';
  $<HTMLInputElement>('isAd').checked = p.isAd;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === key));
}

function reservation(): MessageReservation {
  const when = document.querySelector<HTMLInputElement>('input[name="when"]:checked')!.value;
  if (when === 'once') return { kind: 'once', at: `${val('onceDate')}T${pad(Number(val('onceHour')))}:${pad(Number(val('onceMinute')))}` };
  if (when === 'repeat') {
    return {
      kind: 'repeat',
      everyMonths: Number(val('every')) as MessageRepeatMonths,
      day: Number(val('repeatDay')),
      time: `${pad(Number(val('repeatHour')))}:${pad(Number(val('repeatMinute')))}`,
      startAt: NOW,
    };
  }
  return { kind: 'now' };
}

function render() {
  const template: MessageTemplate = {
    polite: val('polite'),
    casual: val('casual'),
    title: val('title'),
    signature: val('signature'),
    link: checked('link') ? LINK : '',
  };
  const isAd = checked('isAd');
  const hasImage = checked('image');
  const res = reservation();
  $('onceRow').hidden = res.kind !== 'once';
  $('repeatRow').hidden = res.kind !== 'repeat';

  // 보낼 때
  const resIssues = checkMessageReservation(res, NOW);
  const firstAt = res.kind === 'once' ? res.at : res.kind === 'repeat' ? (nextMessageRepeats(res, NOW, 1)[0] ?? NOW) : NOW;
  const upcoming = res.kind === 'repeat' ? nextMessageRepeats(res, NOW, 3) : [];
  const deferred = isAd ? deferMessageOutOfNight(firstAt) : firstAt;
  $('whenNote').innerHTML = [
    ...resIssues.map((i) => `<span class="msg-bad" data-res-issue="${i}">${RESERVE_LABELS[i]}</span>`),
    upcoming.length ? `<span id="upcoming">다음 회차: ${upcoming.map((u) => u.replace('T', ' ')).join(', ')}</span>` : '',
    deferred !== firstAt ? `<span id="nightHint">야간 광고입니다. 동의 안 한 분께도 보내려면 ${deferred.replace('T', ' ')}로 미루세요.</span>` : '',
  ]
    .filter(Boolean)
    .join('<br />');

  // 수신자 목록
  $('recipients').innerHTML = recipients
    .map(
      (r) => `<li class="msg-recipient" data-id="${r.id}">
        <label class="msg-check"><input type="checkbox" ${selected.has(r.id) ? 'checked' : ''} />
          <span><strong>${esc(r.name)}</strong> ${esc(formatMessagePhone(r.phone))}
          <small>${r.honorific ? `호칭 '${esc(r.honorific)}' · ` : ''}${r.speech === 'casual' ? '반말' : '존대'}${r.adConsent ? ' · 광고 동의' : ''}${r.nightAdConsent ? ' · 야간 동의' : ''}${r.optedOut ? ' · 수신거부' : ''}</small></span>
        </label></li>`,
    )
    .join('');
  $<HTMLInputElement>('selectAll').checked = selected.size === recipients.length;

  // 존대 문구 길이(자리표시 그대로)
  const raw = classifyMessage(template.polite, { title: template.title, hasImage });
  $('politeBytes').textContent = `${raw.bytes} / ${raw.limit}바이트 · ${raw.kind ? MESSAGE_KIND_LABELS[raw.kind] : '보낼 수 없음'}(자리표시 치환 전)`;

  // 묶음
  const chosen = recipients.filter((r) => selected.has(r.id));
  const batch = buildMessageBatch(template, chosen, sender, { isAd, sendAt: firstAt, hasImage, optOutNumber: OPT_OUT_NUMBER });
  $('summary').innerHTML = [
    ['send', '보냄', `${batch.items.length}명`],
    ['sms', '단문', `${batch.counts.sms}건`],
    ['lms', '장문', `${batch.counts.lms}건`],
    ['mms', '그림', `${batch.counts.mms}건`],
    ['skip', '제외', `${batch.skipped.length}명`],
  ]
    .map(([id, l, v]) => `<div class="msg-total" data-total="${id}"><span>${l}</span><strong>${v}</strong></div>`)
    .join('');

  const issues: string[] = [];
  if (hasImage) for (const i of checkMessageImage(DEMO_IMAGE)) issues.push(`<li data-issue="${i}">그림: ${i}</li>`);
  for (const i of batch.adIssues) issues.push(`<li data-issue="${i}">${MESSAGE_AD_ISSUE_LABELS[i]}</li>`);
  if (batch.missingCount > 0) issues.push(`<li data-issue="missing">값이 없는 자리표시가 남은 문자 ${batch.missingCount}건 — 보내기 전에 고쳐 주세요</li>`);
  if (batch.counts.error > 0) issues.push(`<li data-issue="too_long">너무 길어 보낼 수 없는 문자 ${batch.counts.error}건</li>`);
  const unsafe = [...new Set(batch.items.flatMap((i) => i.classification.unsafe))];
  if (unsafe.length) issues.push(`<li data-issue="unsafe">휴대폰에서 깨질 수 있는 글자: ${esc(unsafe.join(' '))}</li>`);
  if (resIssues.length) issues.push('<li data-issue="reserve">보낼 때를 고쳐 주세요</li>');
  $('issues').innerHTML = issues.join('');

  $('skipped').innerHTML = batch.skipped
    .map((s) => `<li data-id="${s.recipient.id}" data-reason="${s.reason}">${esc(s.recipient.name)} — ${MESSAGE_SKIP_LABELS[s.reason]}</li>`)
    .join('');

  $('previewList').innerHTML = batch.items
    .map((i) => {
      const c = i.classification;
      const warn = [...c.issues.filter((x) => x !== 'unsafe_chars').map((x) => LENGTH_LABELS[x] ?? x), ...(i.missing.length ? [`빈 값: ${i.missing.join(', ')}`] : [])];
      return `<li class="msg-bubble${i.missing.length || !c.kind ? ' is-warn' : ''}" data-id="${i.recipient.id}" data-kind="${c.kind ?? 'error'}">
        <div class="msg-bubble-head"><strong>${esc(i.recipient.name)}</strong> ${esc(formatMessagePhone(i.phone))}
          <span class="msg-kind">${c.kind ? MESSAGE_KIND_LABELS[c.kind] : '보낼 수 없음'} · ${c.bytes}바이트</span></div>
        ${template.title?.trim() && c.kind !== 'sms' ? `<p class="msg-title">${esc(template.title)}</p>` : ''}
        ${hasImage ? '<div class="msg-image" aria-label="그림">그림</div>' : ''}
        <p class="msg-text">${esc(i.text)}</p>
        ${warn.length ? `<p class="msg-bad">${warn.map(esc).join(' · ')}</p>` : ''}
      </li>`;
    })
    .join('');
}

// ---- 이벤트 ----
$('presets').innerHTML = presets
  .map((p) => `<button type="button" class="msg-chip" data-preset="${p.key}" aria-pressed="false">${esc(p.label)}</button>`)
  .join('');
$('presets').addEventListener('click', (e) => {
  const key = (e.target as HTMLElement).closest<HTMLElement>('[data-preset]')?.dataset.preset;
  if (!key) return;
  applyPreset(key);
  render();
});
$('recipients').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  const id = el.closest<HTMLElement>('[data-id]')?.dataset.id;
  if (!id) return;
  if (el.checked) selected.add(id);
  else selected.delete(id);
  render();
});
$<HTMLInputElement>('selectAll').addEventListener('change', (e) => {
  selected.clear();
  if ((e.target as HTMLInputElement).checked) recipients.forEach((r) => selected.add(r.id));
  render();
});
for (const ev of ['input', 'change']) document.querySelector('main')!.addEventListener(ev, (e) => {
  // 받는 사람 체크는 자기 핸들러가 처리한다(체크박스는 input 이 change 보다 먼저 와서, 여기서 다시 그리면 전체 선택이 되돌아간다).
  const t = e.target as HTMLElement;
  if (t.closest('#recipients') || t.id === 'selectAll') return;
  render();
});

applyPreset('birthday');
render();
