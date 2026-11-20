// 첨부·서명 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const set = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); if (el.type === 'checkbox') el.checked = ${q(v)} === 'on'; else el.value = ${q(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(80);
  };
  const orders = () => evaluate(`[...document.querySelectorAll('#attList .cf-order')].map((e) => e.textContent).join(',')`);

  await click('#add2');
  check('진단서 2장 → 합계 2', (await text('#attSummary')).includes('2 / 50'), await text('#attSummary'));
  await click('#add30');
  await click('#add10');
  check('42장', (await text('#attSummary')).includes('42 / 50'), await text('#attSummary'));
  await click('#add10');
  check('한도 넘으면 전부 거부 + 들어갈 수 있는 장수', (await text('#attMsg')).includes('8장'), await text('#attMsg'));
  check('거부된 묶음은 붙지 않음', (await text('#attSummary')).includes('42 / 50'));
  await click('#attList li:first-child .cf-del');
  check('삭제 후 40장, 순서 1..n', (await text('#attSummary')).includes('40 / 50') && (await orders()) === '1,2', await orders());
  await click('#attList li:last-child .cf-first');
  check('맨 앞으로 → 영수증이 1번', (await text('#attList li:first-child')).includes('영수증'));
  await click('#attList li:first-child .cf-mode');
  check('원본/스캔 전환', (await text('#attList li:first-child')).includes('스캔'));
  await shot('01-attachments');

  await click('.cf-sign[data-role="insured"]');
  check('동일 토글 켜짐 + 피보험자 서명 → 완료', (await text('#sigResult')).includes('서명 완료'), await text('#sigResult'));
  await set('#sameContractor', 'off');
  check('계약자 동일 끄면 계약자 서명 필요', (await text('#sigResult')).includes('계약자'), await text('#sigResult'));
  await set('#sameContractor', 'on');
  await set('#minor', 'on');
  await set('#guardian', 'joint');
  const r = await text('#sigResult');
  check('미성년 공동친권 → 친권자 두 명 필요', r.includes('친권자(부)') && r.includes('친권자(모)'), r);
  await click('.cf-sign[data-role="guardian_father"]');
  await click('.cf-sign[data-role="guardian_mother"]');
  check('친권자 서명 후 완료', (await text('#sigResult')).includes('서명 완료'), await text('#sigResult'));
  await click('#editDoc');
  check('서명 뒤 문서 수정 → 다시 서명', (await text('#sigResult')).includes('다시 서명'), await text('#sigResult'));
  await shot('02-signatures');

  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
