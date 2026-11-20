// 감사 로그 체인 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(400);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  await sleep(500);
  check('기록 6건', (await evaluate(`document.querySelectorAll('#rows tbody tr').length`)) === 6);
  check('처음엔 체인 정상', (await text('#verify')).includes('정상'), await text('#verify'));
  check('정규화 문자열 표시(v2 jsonb 배열)', (await text('#canon')).startsWith('[2, '), await text('#canon'));
  await shot('01-ok');
  await click('#tamper');
  check('3번 행 내용 변경 → 3번 변조', (await text('#verify')).includes('3번') && (await text('#verify')).includes('기록 당시와 다릅니다'), await text('#verify'));
  await click('#reset');
  await click('#delete');
  check('3번 행 삭제 → 3번 없음', (await text('#verify')).includes('3번 행이 없습니다'), await text('#verify'));
  await click('#reset');
  await click('#forge');
  check('해시까지 고치면 다음 행에서 연결 끊김', (await text('#verify')).includes('4번') && (await text('#verify')).includes('이어지지'), await text('#verify'));
  await click('#reset');
  await click('#rewrite');
  check('전체 재작성은 체인은 통과, 앵커가 잡음', (await text('#verify')).includes('앵커'), await text('#verify'));
  await shot('02-rewrite');
  await click('#reset');
  check('되돌리면 정상', (await text('#verify')).includes('정상'));
  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
