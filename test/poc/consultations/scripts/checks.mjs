// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. evaluate 는 페이지 안에서 식을 계산해 값을 돌려준다.
// 기대값은 src/demo-data.ts(오늘 2026-11-17 14:00 고정, 기간 이번 달) 기준이다.
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const rows = () => evaluate(`document.querySelectorAll('#list .consult-row').length`);
  const total = (id) => evaluate(`document.querySelector('[data-total="${id}"] strong').textContent`);
  const stageText = (s) => evaluate(`document.querySelector('[data-stage="${s}"] span').textContent`);
  const click = async (sel) => {
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    await sleep(50);
  };
  const setVal = async (sel, value, ev = 'input') => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('${ev}', { bubbles: true })); })()`);
    await sleep(50);
  };
  const pickViewer = (key) => setVal('#viewer', key, 'change');
  const errors = () => evaluate(`[...document.querySelectorAll('.consult-error')].map(e => e.dataset.error).join(',')`);

  // 설계사 본인, 이번 달
  check('합계: 상담 고객 10명', (await total('customers')) === '10명');
  check('합계: 예정 8회, 완료 9회', (await total('scheduled')) === '8회' && (await total('done')) === '9회');
  check('합계: 지난 예정 2회 경고색', (await total('overdue')) === '2회' && (await evaluate(`document.querySelector('[data-total="overdue"]').classList.contains('consult-total--warn')`)));
  check('7단계 카드 7개, bocare 순서', (await evaluate(`[...document.querySelectorAll('.consult-stage b')].map(b => b.textContent).join(',')`)) === '전화상담,초회상담,정보수집,상품제안,계약체결,증권전달,기타상담');
  check('전화상담 예정 2 · 완료 2', (await stageText('phone')) === '예정 2 · 완료 2');
  check('계약체결 예정 2 · 완료 0', (await stageText('contract')) === '예정 2 · 완료 0');
  check('목록 18건(취소 포함), 시각순 첫 건 임시우', (await rows()) === 18 && (await evaluate(`document.querySelector('#list .consult-row strong').textContent`)) === '임시우');
  check('취소 건은 버튼 없음', (await evaluate(`document.querySelector('[data-id="d012"] .consult-row-actions')`)) === null);
  await shot('1-planner');

  // 고객별 진행
  await click('#tabProgress');
  check('고객별 진행 10명', (await evaluate(`document.querySelectorAll('#progress .consult-row').length`)) === 10);
  check('지난 예정 고객이 먼저(이서연, 윤지아), 다음 정우진', (await evaluate(`[...document.querySelectorAll('#progress .consult-row strong')].slice(0,3).map(s => s.textContent).join(',')`)) === '이서연,윤지아,정우진');
  check('김민준 상품제안까지 4칸', (await evaluate(`document.querySelectorAll('#progress [data-key="id:cu01"] .consult-steps li.is-on').length`)) === 4);
  await shot('2-progress');
  await click('#tabList');

  // 단계·상태·검색 필터
  await click('[data-stage="contract"]');
  check('계약체결 카드 누르면 2건, 해제 칩 표시', (await rows()) === 2 && (await evaluate(`!document.querySelector('#clearStage').hidden`)));
  await click('#clearStage');
  check('칩 누르면 해제', (await rows()) === 18);
  await setVal('#state', 'overdue', 'change');
  check('지난 예정 필터 2건', (await rows()) === 2);
  await setVal('#state', '', 'change');
  await setVal('#query', '김민');
  check('이름 검색 "김민" 2건', (await rows()) === 2);
  await setVal('#query', '6006');
  check('전화 검색 "6006" → 윤지아', (await rows()) === 1 && (await evaluate(`document.querySelector('#list .consult-row strong').textContent`)) === '윤지아');
  await setVal('#query', '');

  // 완료 표시
  await click('[data-id="d008"] [data-act="done"]');
  check('지난 예정 완료 처리 → 지난 예정 1회, 완료 10회', (await total('overdue')) === '1회' && (await total('done')) === '10회');
  check('완료 처리한 행은 완료 배지', (await evaluate(`document.querySelector('[data-id="d008"]').dataset.state`)) === 'done');

  // 등록 폼
  await click('#openForm');
  check('등록 폼 열림', (await evaluate(`document.querySelector('#form').open`)) === true);
  check('설계사 본인은 담당 설계사 칸 숨김', (await evaluate(`document.querySelector('#plannerRow').hidden`)) === true);
  await click('#saveForm');
  check('빈 저장 → 이름·단계 오류', (await errors()) === 'customerName,stage');
  await setVal('[name="customerName"]', '정우진', 'change');
  check('등록된 이름 고르면 연락처 채움', (await evaluate(`document.querySelector('[name="phone"]').value`)) === '010-2000-5005');
  await setVal('[name="phone"]', '12-34');
  await setVal('[name="stage"]', 'first_meeting', 'change');
  await click('#saveForm');
  check('잘못된 전화 → 전화 오류만', (await errors()) === 'phone');
  await setVal('[name="phone"]', '010-2000-5005');
  await setVal('[name="hour"]', '4', 'change');
  await setVal('[name="minute"]', '30', 'change');
  await click('#saveForm');
  check('오후 4:30 → 4시 상담과 겹침 경고', (await evaluate(`!document.querySelector('#conflict').hidden && document.querySelector('#conflict').textContent.includes('오후 4:00 정우진')`)) === true);
  check('버튼이 "그래도 저장"', (await evaluate(`document.querySelector('#saveForm').textContent`)) === '그래도 저장');
  await shot('3-form');
  await click('#saveForm');
  check('한 번 더 누르면 저장, 폼 닫힘', (await evaluate(`document.querySelector('#form').open`)) === false && (await rows()) === 19);
  check('예정 8회(완료 처리 −1, 새 상담 +1)', (await total('scheduled')) === '8회');

  // 보조: 배정 설계사 대리 입력
  await pickViewer('assistant');
  check('보조: 같은 목록과 완료 버튼', (await rows()) === 19 && (await evaluate(`document.querySelectorAll('#list [data-act="done"]').length`)) > 0);
  await click('#openForm');
  check('보조: 담당 설계사 칸 보임(한설계)', (await evaluate(`!document.querySelector('#plannerRow').hidden && document.querySelector('[name="planner"]').selectedOptions[0].textContent === '한설계'`)) === true);
  await click('#cancelForm');

  // 대표: 열람만
  await pickViewer('owner');
  check('대표: 조직 전체 23건', (await rows()) === 23);
  check('대표: 등록·완료 버튼 없음', (await evaluate(`document.querySelector('#openForm').hidden && document.querySelectorAll('#list [data-act]').length === 0`)) === true);
  check('대표: 담당 설계사 표시', (await evaluate(`document.querySelector('#list').textContent.includes('담당 이설계')`)) === true);
  await shot('4-owner');

  // 다른 설계사·다른 조직
  await pickViewer('planner2');
  check('이설계: 본인 4건만', (await rows()) === 4);
  await pickViewer('other');
  check('다른 조직: 빈 목록, 등록 버튼 없음', (await evaluate(`!!document.querySelector('#list .consult-empty') && document.querySelector('#openForm').hidden`)) === true);
  await pickViewer('planner');

  if (mobile) {
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth <= 375')) === true);
    await shot('5-mobile');
    await click('#openForm');
    check('모바일 폼 가로 넘침 없음', (await evaluate(`document.querySelector('#form').getBoundingClientRect().right <= 375`)) === true);
    await shot('6-mobile-form');
  }
}
