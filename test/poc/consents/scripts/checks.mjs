// 동의·위임 PoC 화면 점검 항목. smoke.mjs 가 Chrome DevTools 프로토콜로 돌린다.
const q = (s) => JSON.stringify(s);

export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const stateOf = (type) => text(`#detail tr[data-type="${type}"] .cons-state`);
  const setValue = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); el.value = ${q(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(80);
  };
  const setChecked = async (sel, on) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); if (el.checked !== ${on}) el.click(); })()`);
    await sleep(80);
  };
  const runCheck = async (ids) => {
    for (const id of ['c1', 'c2', 'c3', 'c4']) await setChecked(`.cons-subject[value="${id}"]`, ids.includes(id));
    await click('#checkBtn');
    return text('#checkResult');
  };

  check('고객 4명 표시', (await evaluate(`document.querySelectorAll('.cons-row').length`)) === 4);

  await click('.cons-row[data-id="c1"]');
  check('상세에 동의 8종 표시', (await evaluate(`document.querySelectorAll('#detail tr[data-type]').length`)) === 8);
  check('김민준 수집이용 유효', (await stateOf('collect_use')) === '유효');
  await shot('01-detail');

  const r1 = await runCheck(['c1']);
  check('김민준만 점검 → 청구 가능', r1.includes('청구 가능') && !r1.includes('부족'), r1);
  const r2 = await runCheck(['c1', 'c2']);
  check('김민준+이서연 → 동의 부족, 위임 빠짐 표시', r2.includes('동의 부족') && r2.includes('청구 대리 위임'), r2);
  await shot('02-check');

  await click('.cons-row[data-id="c2"]');
  check('이서연 수집이용 구버전 경고', (await text('#detail tr[data-type="collect_use"]')).includes('구버전'));
  await setChecked('#strict', true);
  check('새 버전 필수 켜면 이서연 수집이용 기록 오류', (await stateOf('collect_use')) === '기록 오류');
  await setChecked('#strict', false);

  await click('.cons-row[data-id="c1"]');
  await click('#detail tr[data-type="sensitive"] .cons-revoke');
  check('철회 누르면 민감정보 철회', (await stateOf('sensitive')) === '철회');
  const r3 = await runCheck(['c1']);
  check('철회 후 김민준 점검 → 부족', r3.includes('동의 부족') && r3.includes('민감정보'), r3);

  await click('.cons-row[data-id="c2"]');
  await setValue('#addType', 'claim_delegation');
  await setValue('#addMethod', 'in_person_signature');
  await setChecked('#noEvidence', true);
  await click('#addBtn');
  check('증빙 없이 추가하면 오류 표시', (await text('#addErrors')).includes('서명 기록'), await text('#addErrors'));
  check('오류 기록은 저장 안 됨', (await stateOf('claim_delegation')) === '없음');
  await setChecked('#noEvidence', false);
  await click('#addBtn');
  check('정상 추가하면 위임 유효', (await stateOf('claim_delegation')) === '유효');
  await shot('03-add');

  await setValue('#within', '30');
  const e30 = await text('#expiring');
  check('만료 임박 30일 → 김민준 고유식별 포함', e30.includes('김민준') && e30.includes('고유식별'), e30);
  await setValue('#within', '7');
  check('만료 임박 7일 → 김민준 고유식별 제외', !(await text('#expiring')).includes('김민준'));

  await mobile();
  check(
    '모바일 375px 가로 스크롤 없음',
    await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`),
  );
  await shot('04-mobile');
}
