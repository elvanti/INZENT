// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. evaluate 는 페이지 안에서 식을 계산해 값을 돌려준다.
// 기대값은 src/demo-data.ts 기준이다(한설계 청구 13건 중 1건 삭제, 이설계 2건).
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
  const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const total = (id) => text(`[data-total="${id}"] strong`);
  const tabCount = (t) => text(`[data-tab="${t}"] b`);
  const rowNos = () => evaluate(`[...document.querySelectorAll('#list .claim-row .claim-no')].map(e => e.textContent)`);
  const click = async (sel) => {
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    await sleep(50);
  };
  const setVal = async (sel, value, ev = 'input') => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('${ev}', { bubbles: true })); })()`);
    await sleep(50);
  };
  const open = (no) => click(`.claim-row[data-id="c${no}"] .claim-open`);
  const action = (label) => evaluate(`(() => { const b = [...document.querySelectorAll('#detail button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`).then(async (ok) => (await sleep(50), ok));
  const status = () => text('#detail h2 .claim-badge');
  const pickViewer = (key) => setVal('#viewer', key, 'change');

  // 한설계, 처음 화면
  check('합계: 전체 12건(삭제 제외), 지급액 405,000원', (await total('all')) === '12건' && (await total('paid')) === '405,000원');
  check('지급 확인 2건, 지급액 미입력 1건', (await total('paidCount')) === '2건' && (await total('unpaid')) === '1건');
  check('탭 건수: 작성 중 4, 비대면 대기 1, 실패 2, 청구 완료 3', [await tabCount('drafting'), await tabCount('untact'), await tabCount('failed'), await tabCount('completed')].join(',') === '4,1,2,3');
  const nos = await rowNos();
  check('목록 12건, 최근 작성순(#112 먼저), 삭제한 #113 없음', nos.length === 12 && nos[0] === '#112' && !nos.includes('#113'));
  await shot('1-list');

  await click('[data-tab="failed"]');
  check('실패 탭 2건(#104, #103)', JSON.stringify(await rowNos()) === '["#104","#103"]');
  await click('[data-tab="all"]');
  await setVal('#query', '한화');
  check('보험사 검색 "한화" → #102', JSON.stringify(await rowNos()) === '["#102"]');
  await setVal('#query', '108');
  check('청구번호 검색 108', JSON.stringify(await rowNos()) === '["#108"]');
  await setVal('#query', '');
  await setVal('#line', 'pet', 'change');
  check('업권 펫보험 1건', JSON.stringify(await rowNos()) === '["#106"]');
  await setVal('#line', '', 'change');

  // 일괄 전송 점검(처음 상태에서 전부 선택)
  await click('#selectAll');
  await click('#bulkBtn');
  check('일괄 전송: 새로 2건(#108·#112), 재시도 2건(#103·#104), 보험사 5곳', (await text('#bulkSummary')) === '새로 보냄 2건 · 재시도 2건 · 보험사 5곳');
  check('나머지 8건은 보낼 수 있는 상태 아님', (await count('#bulkResult [data-reason="not_ready"]')) === 8);
  await click('#selectAll');

  // 엑셀
  await click('#exportBtn');
  const csv = await text('#csvPreview');
  check('CSV 머리 줄, 기본 마스킹(이*연), 메모 열 없음', csv.startsWith('청구번호,상태,업권,피보험자') && csv.split('\n')[1].includes(',이*연,') && !csv.split('\n')[0].includes('메모'));
  await click('#unmask');
  await click('#exportBtn');
  const csv2 = await text('#csvPreview');
  check('마스킹 해제: 이름 그대로, 메모 열', csv2.split('\n')[1].includes(',이서연,') && csv2.split('\n')[0].endsWith('메모'));
  await click('#unmask');

  // #107 서명 완료 → 문서 생성 → 전송 → 전달
  await open(107);
  check('#107 서명 완료, 문서 생성 버튼', (await status()) === '서명 완료' && (await count('#detail [data-crypto="1"]')) === 1);
  await click('#detail [data-crypto="1"]');
  check('문서 생성 → 문서 준비, 대상도 문서 준비, 이력 1줄(문서 생성 경로)', (await status()) === '문서 준비' && (await text('#targets li')).includes('문서 준비') && (await count('#history li')) === 1 && (await text('#history')).includes('문서 생성 경로'));
  check('전송 시작', await action('전송 시작'));
  check('전송 중: 결과 흉내 버튼', (await status()) === '전송 중' && (await count('#targets [data-result]')) === 2);
  await click('#targets [data-result="delivered"]');
  check('하나뿐인 보험사 전달 → 청구 완료, 이력 3줄', (await status()) === '청구 완료' && (await count('#history li')) === 3);
  check('탭 건수: 작성 중 3, 청구 완료 4', (await tabCount('drafting')) === '3' && (await tabCount('completed')) === '4');

  // #108 두 보험사 중 하나 실패 → 일부 실패
  await open(108);
  await action('전송 시작');
  await click('#targets li[data-seq="1"] [data-result="delivered"]');
  check('한 곳 전달, 한 곳 남음 → 아직 전송 중', (await status()) === '전송 중');
  await click('#targets li[data-seq="2"] [data-result="failed"]');
  check('나머지 실패 → 일부 실패, 실패 탭 3', (await status()) === '일부 실패' && (await tabCount('failed')) === '3');
  await shot('2-partial');

  // #101 지급액, 재청구
  await open(101);
  await setVal('#noteForm [name="paid"]', '125만');
  await click('#saveNote');
  check('지급액 "125만" → 1,250,000원, 합계 1,335,000원', (await evaluate(`document.querySelector('#noteForm [name="paid"]').value`)) === '1250000' && (await total('paid')) === '1,335,000원');
  check('재청구 버튼', await action('재청구'));
  check('새 청구 #116 작성 중, 재청구 사슬 #101 → #111 → #116', (await text('#detail h2')).startsWith('#116') && (await status()) === '작성 중' && (await text('#chain')) === '재청구: #101 → #111 → #116');
  check('전체 13건', (await total('all')) === '13건');
  await setVal('#noteForm [name="paid"]', '1000');
  await click('#saveNote');
  check('작성 중 청구에 지급액 → 오류', (await count('#noteErrors [data-error="paid_before_sent"]')) === 1);
  await shot('3-reclaim');

  // 삭제
  await open(109);
  await action('삭제');
  check('전송 중(#109) 삭제 거부', (await text('#message')) === '전송 중인 청구는 삭제할 수 없습니다.');
  await open(106);
  await action('삭제');
  check('#106 삭제 → 목록에서 빠짐, 전체 12건', !(await rowNos()).includes('#106') && (await total('all')) === '12건');

  // 보는 사람
  await pickViewer('assistant');
  check('보조: 같은 12건', (await count('#list .claim-row')) === 12);
  await open(112);
  check('보조: 문서 준비 건에 전송 버튼 없음, 수정 버튼은 있음, 삭제 없음', !(await evaluate(`[...document.querySelectorAll('#detail button')].some(b => b.textContent.trim() === '전송 시작')`)) && (await evaluate(`[...document.querySelectorAll('#detail button')].some(b => b.textContent.trim() === '수정(문서 무효화)')`)) && (await count('#deleteBtn')) === 0);
  await click('#selectAll');
  await click('#bulkBtn');
  check('보조: 일괄 전송은 모두 권한 없음', (await text('#bulkSummary')) === '새로 보냄 0건 · 재시도 0건 · 보험사 0곳' && (await count('#bulkResult [data-reason="no_permission"]')) === 12);

  await pickViewer('owner');
  check('대표: 조직 전체 14건, 담당 표시', (await count('#list .claim-row')) === 14 && (await text('.claim-row[data-id="c114"] .claim-meta')).includes('담당 이설계'));
  await open(114);
  check('대표: 열람만(상태 버튼 없음, 메모 잠김), 삭제는 가능', (await count('#actions button')) === 0 && (await evaluate(`document.querySelector('#noteForm textarea').disabled`)) && (await count('#deleteBtn')) === 1);
  await shot('4-owner');

  await pickViewer('other');
  check('다른 조직: 빈 목록', (await count('#list .claim-row')) === 0 && (await total('all')) === '0건');

  if (mobile) {
    await pickViewer('planner');
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375);
    await open(103);
    check('모바일: 상세가 목록 아래로, 가로 넘침 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375 && !(await evaluate(`document.querySelector('#detail').hidden`)));
    await shot('5-mobile');
  }
}
