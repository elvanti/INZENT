// 권한 매트릭스 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const set = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); if (el.type === 'checkbox') el.checked = ${q(v)} === 'on'; else el.value = ${q(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(80);
  };
  check('권한 34개 행', (await evaluate(`document.querySelectorAll('#matrix tbody tr').length`)) === 34);
  check('assistant는 claim.send 없음', (await text(`#matrix tr[data-perm="claim.send"] td[data-role="assistant"]`)).trim() === '–');
  check('planner는 claim.send 있음', (await text(`#matrix tr[data-perm="claim.send"] td[data-role="planner"]`)).trim() === '✓');
  await shot('01-matrix');

  await set('#role', 'planner');
  await set('#perm', 'claim.send');
  await set('#mfa', 'off');
  check('MFA 없이 전송 → MFA 필요', (await text('#decision')).includes('MFA'), await text('#decision'));
  await set('#mfa', 'on');
  check('MFA 있으면 허용', (await text('#decision')).includes('허용'), await text('#decision'));
  await set('#role', 'assistant');
  check('assistant 전송 → 권한 없음', (await text('#decision')).includes('권한 없음'), await text('#decision'));

  check('대리 접속 기본 → 유효', (await text('#grantResult')).includes('유효'), await text('#grantResult'));
  await set('#gNow', '2026-11-18T18:00');
  check('만료 시각과 같으면 무효', (await text('#grantResult')).includes('무효'), await text('#grantResult'));
  await set('#gNow', '2026-11-18T12:00');
  await set('#gRevoked', 'on');
  check('철회되면 무효', (await text('#grantResult')).includes('무효'), await text('#grantResult'));
  await set('#gRevoked', 'off');
  check('승인 중에도 민감 열람 불가', (await text('#grantSensitive')).includes('불가'), await text('#grantSensitive'));
  await shot('02-decide');

  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
