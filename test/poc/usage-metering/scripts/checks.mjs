// 사용량 계량 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const cell = (kind) => text(`#totals tr[data-kind="${kind}"]`);
  check('종류 6줄', (await evaluate(`document.querySelectorAll('#totals tbody tr').length`)) === 6);
  await click('#fax10');
  check('팩스 10장 계량', (await cell('fax_page')).includes('10'), await cell('fax_page'));
  await click('#fax10again');
  check('같은 접수번호 재전송 알림은 건너뜀', (await text('#log')).includes('건너뜀') && (await cell('fax_page')).includes('10'), await text('#log'));
  await click('#faxRefund');
  check('실패 환불 → 순사용량 6', (await cell('fax_page')).includes('6'), await cell('fax_page'));
  await click('#faxConflict');
  check('같은 키 다른 장수는 충돌', (await text('#log')).includes('충돌'), await text('#log'));
  for (let i = 0; i < 9; i++) await click('#sms');
  check('문자 9건 → 한도 10의 80% 경고', (await cell('sms')).includes('경고'), await cell('sms'));
  await click('#sms');
  await click('#sms');
  check('문자 11건 → 초과', (await cell('sms')).includes('초과'), await cell('sms'));
  await click('#storage');
  check('저장 0.1+0.2 GB·일 = 0.3', (await cell('storage_gb_day')).includes('0.3'), await cell('storage_gb_day'));
  check('청구서 초안: 단가 없음 → 월 요금만', (await text('#invoice')).includes('32,890'), await text('#invoice'));
  await shot('01-usage');
  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('02-mobile');
}
