// 비대면 서명 링크 PoC 점검 항목. smoke.mjs 가 Chrome DevTools 프로토콜로 돌린다.
const q = (s) => JSON.stringify(s);

export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(150);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const setValue = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); el.value = ${q(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  };
  const lastRow = `.sl-row:last-child`;
  const verify = async (v) => {
    await setValue('#birth', v);
    await click('#verifyBtn');
    return text('#customerMsg');
  };

  await click('#createBtn');
  check('링크 생성 → 발송됨', (await text(`${lastRow} .sl-status`)) === '발송됨', await text('#plannerMsg'));
  await click('#createBtn');
  check('열린 링크가 있으면 새로 못 만듦', (await text('#plannerMsg')).includes('열려 있는'), await text('#plannerMsg'));

  await click(`${lastRow} .sl-open-customer`);
  check('고객이 열면 고객 열람', (await text(`${lastRow} .sl-status`)) === '고객 열람');
  const m1 = await verify('850308');
  check('틀리면 남은 횟수 안내', m1.includes('남은 횟수 4'), m1);
  const m2 = await verify('85-3');
  check('형식 오류는 안내만, 시도 수 그대로', m2.includes('6자리') && (await text(`${lastRow} .sl-attempts`)).includes('1/5'), m2);
  const m3 = await verify('1985-03-07');
  check('맞으면 확인 완료', m3.includes('확인'), m3);
  await click('#submitBtn');
  check('제출하면 제출 완료', (await text(`${lastRow} .sl-status`)) === '제출 완료');
  await shot('01-submitted');

  await click('#createBtn');
  check('제출 뒤에는 새 링크 생성 가능', (await evaluate(`document.querySelectorAll('.sl-row').length`)) === 2);
  await click(`${lastRow} .sl-resend`);
  check('바로 재발송하면 거부(간격)', (await text('#plannerMsg')).includes('잠시 뒤'), await text('#plannerMsg'));
  await click('#tick1h');
  await click(`${lastRow} .sl-resend`);
  check('1시간 뒤 재발송 → 발송 2회', (await text(`${lastRow} .sl-sent`)).includes('2'), await text(`${lastRow} .sl-sent`));
  await click('#openOld');
  check('옛 링크로 열면 거부', (await text('#customerMsg')).includes('최근에 받은 링크'), await text('#customerMsg'));
  await click(`${lastRow} .sl-open-customer`);
  for (let i = 0; i < 5; i++) await verify('000101');
  check('5번 틀리면 영구 잠김', (await text(`${lastRow} .sl-status`)) === '잠김' && (await text('#customerMsg')).includes('잠겼'));
  const m4 = await verify('850307');
  check('잠긴 뒤에는 맞아도 거부', m4.includes('잠겼'), m4);
  await shot('02-locked');

  await click('#createBtn');
  check('잠긴 뒤 새 링크 생성 가능', (await evaluate(`document.querySelectorAll('.sl-row').length`)) === 3);
  await click('#tick3d');
  check('3일 지나면 만료', (await text(`${lastRow} .sl-status`)) === '만료');
  await click(`${lastRow} .sl-open-customer`);
  check('만료 링크를 열면 유효기간 안내', (await text('#customerMsg')).includes('유효기간'), await text('#customerMsg'));

  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
