// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. evaluate 는 페이지 안에서 식을 계산해 값을 돌려준다.
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const rows = (id) => evaluate(`document.querySelectorAll('#${id} tbody tr').length`);
  const names = (id) => evaluate(`[...document.querySelectorAll('#${id} tbody tr td:first-child')].map(td => td.firstChild.textContent).join(',')`);
  const scope = () => evaluate(`document.querySelector('#scope').dataset.scope`);
  const hidden = (id) => evaluate(`document.getElementById('${id}').hidden`);
  const pickViewer = async (key) => {
    await evaluate(`(() => { const s = document.querySelector('#viewer'); s.value = '${key}'; s.dispatchEvent(new Event('change')); })()`);
    await sleep(50);
  };

  // 대표: 조직 전체
  check('대표 → 조직 전체', (await scope()) === 'organization');
  check('합계 카드 6개', (await evaluate(`document.querySelectorAll('#kpis .org-perf-kpi').length`)) === 6);
  check('팀 3행(강남1·2팀, 팀 없음)', (await names('teams')) === '강남1팀,강남2팀,팀 없음');
  check('설계사 7행(퇴사자 빠짐, 대표 본인 계약 있음)', (await rows('planners')) === 7 && !(await names('planners')).includes('윤설계'));
  check('정설계 유지율 주의 표시', (await evaluate(`!!document.querySelector('#planners tr[data-row="u-jung"] .org-perf-badge')`)) === true);
  check('13회차 경고 카드 아님(조직 합계 80% 이상)', (await evaluate(`document.querySelector('[data-kpi="r13"]').classList.contains('org-perf-kpi--warn')`)) === false);
  check('6개월 추이 막대', (await evaluate(`document.querySelectorAll('#trend g[data-month]').length`)) === 6);
  await shot('1-owner');

  // 퇴사자 표시
  await evaluate(`(() => { const c = document.querySelector('#inactive'); c.checked = true; c.dispatchEvent(new Event('change')); })()`);
  check('퇴사자 행 표시 → 윤설계 "퇴사"', (await evaluate(`document.querySelector('#planners tr[data-row="u-yoon"] .org-perf-badge--muted')?.textContent`)) === '퇴사');
  await evaluate(`(() => { const c = document.querySelector('#inactive'); c.checked = false; c.dispatchEvent(new Event('change')); })()`);

  // 실적 기준 전환
  const before = await evaluate(`document.querySelector('[data-kpi="completed"] strong').textContent`);
  await evaluate(`document.querySelector('[data-basis="firstPayment"]').click()`);
  check('첫 납입일 기준 선택 표시', (await evaluate(`document.querySelector('[data-basis="firstPayment"]').getAttribute('aria-checked')`)) === 'true');
  check('기준 바꾸면 완료 금액이 바뀜', (await evaluate(`document.querySelector('[data-kpi="completed"] strong').textContent`)) !== before);
  await evaluate(`document.querySelector('[data-basis="contract"]').click()`);

  // 지난달
  await evaluate(`(() => { const s = document.querySelector('#month'); s.value = s.options[1].value; s.dispatchEvent(new Event('change')); })()`);
  check('기준월 변경 반영', (await evaluate(`document.querySelector('#scope').textContent.startsWith('2026년 10월')`)) === true);
  await evaluate(`(() => { const s = document.querySelector('#month'); s.value = s.options[0].value; s.dispatchEvent(new Event('change')); })()`);

  // 팀장
  await pickViewer('leader');
  check('팀장 → 내 팀', (await scope()) === 'team');
  check('팀장: 팀 1행', (await names('teams')) === '강남1팀');
  check('팀장: 설계사 3명(자기 팀)', (await rows('planners')) === 3);
  await shot('2-leader');

  // 설계사
  await pickViewer('planner');
  check('설계사 → 본인', (await scope()) === 'self');
  check('설계사: 팀 표 숨김', (await hidden('teamsSec')) === true);
  check('설계사: 본인 1행', (await names('planners')) === '한설계');

  // 보조
  await pickViewer('assistant');
  check('보조 → 배정 설계사 2명', (await scope()) === 'assigned' && (await names('planners')) === '최설계,정설계');

  // 다른 조직
  await pickViewer('other');
  check('다른 조직 → 빈 화면', (await hidden('kpis')) === true && (await hidden('plannersSec')) === true);
  check('다른 조직 → 안내 문구', (await evaluate(`!!document.querySelector('.org-perf-empty')`)) === true);
  await pickViewer('owner');

  if (mobile) {
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth <= 375')) === true);
    await shot('3-mobile');
  }
}
