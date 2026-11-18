// 보관·파기 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const row = (id) => text(`#claims tr[data-id="${id}"]`);
  const frow = (id) => text(`#files tr[data-id="${id}"]`);
  check('청구 5건', (await evaluate(`document.querySelectorAll('#claims tbody tr').length`)) === 5);
  check('만료 지난 완료 청구 → 파기 후보', (await row('c1')).includes('파기 후보'), await row('c1'));
  check('만료일 당일 → 아직 보관', (await row('c2')).includes('보관'), await row('c2'));
  check('진행 중 → 보류', (await row('c3')).includes('보류'), await row('c3'));
  check('파일: 청구 남아 있으면 보류', (await frow('f2')).includes('보류'), await frow('f2'));
  check('파일: 청구와 함께 파기', (await frow('f1')).includes('파기 후보'), await frow('f1'));
  await click('#plus1d');
  check('하루 지나면 당일 만료 청구도 후보', (await row('c2')).includes('파기 후보'), await row('c2'));
  await shot('01-retention');

  await click('#closeBtn');
  check('해지 요청 → 유예 30일, 반출 가능', (await text('#tenant')).includes('유예') && (await text('#tenant')).includes('30일'), await text('#tenant'));
  await click('#cancelBtn');
  check('유예 중 취소 → 사용 중', (await text('#tenant')).includes('사용 중'), await text('#tenant'));
  await click('#closeBtn');
  await click('#plus30d');
  check('30일 뒤 → 파기 예정, 반출 불가', (await text('#tenant')).includes('파기 예정') && (await text('#tenant')).includes('반출 불가'), await text('#tenant'));
  await click('#cancelBtn');
  check('유예 지나면 취소 불가', (await text('#tenantMsg')).includes('유예'), await text('#tenantMsg'));
  await click('#purgeBtn');
  check('파기 완료 → 해지됨', (await text('#tenant')).includes('해지됨'), await text('#tenant'));
  await shot('02-tenant');
  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
