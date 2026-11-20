// 보험내역 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const set = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); el.value = ${q(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(50);
  };
  check('기존 증권 4건 요약', (await evaluate(`document.querySelectorAll('#summary tbody tr').length`)) === 4);
  check('월 보험료 합계는 납입 중만', (await text('#total')).includes('85,000'), await text('#total'));
  check('만기 임박 표시', (await text('#summary')).includes('30일 안 만기'));

  await set('#product', '');
  await click('#saveBtn');
  check('상품명 없으면 오류', (await text('#errors')).includes('상품명'), await text('#errors'));
  await set('#product', '실손의료보험');
  await set('#premium', '5.5만');
  await set('#endTerm', 'y20');
  await set('#payTerm', 'y30');
  await click('#saveBtn');
  check('납입 30년 > 만기 20년 오류', (await text('#errors')).includes('납입 기간'), await text('#errors'));
  await set('#payTerm', 'y20');
  await set('#policyNo', 'K-1001');
  await click('#saveBtn');
  check('같은 증권번호 중복 오류', (await text('#errors')).includes('이미 있습니다'), await text('#errors'));
  await set('#policyNo', 'K-2002');
  await set('#contract', '2027-01-01');
  await click('#saveBtn');
  check('미래 계약일 오류', (await text('#errors')).includes('미래'), await text('#errors'));
  await set('#contract', '2024-02-29');
  await click('#saveBtn');
  check('정상 저장 → 5건, 보험료 55,000원 반영', (await evaluate(`document.querySelectorAll('#summary tbody tr').length`)) === 5 && (await text('#total')).includes('140,000'), await text('#total'));
  check('2월 29일 계약 20년 만기 = 2044-02-29', (await text('#summary')).includes('2044-02-29'));
  await shot('01-policies');

  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('02-mobile');
}
