// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. 기대값은 손으로 계산한 값이다(엔진 README 의 방법).
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
  const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const hidden = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).hidden`);
  const set = async (name, value) => {
    await evaluate(`(() => { const e = document.querySelector('[name="${name}"]'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(50);
  };
  const click = async (sel) => {
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    await sleep(50);
  };
  const total = () => text('#totalPayout');
  const pay = (key) => text(`.sil-line[data-key="${key}"] .sil-pay`);
  const compare = (g) => text(`#compare [data-gen="${g}"] strong`);
  const warnings = () => evaluate(`[...document.querySelectorAll('#warnings li')].map(li => li.dataset.warning).join(',')`);

  check('예상치 안내 문구 항상 보임', (await text('#disclaimer')).startsWith('참고용 예상치입니다.'));
  check('4세대 의원: 급여 5만 → 4만, 비급여 10만 → 7만, 합계 110,000원', (await pay('covered')) === '40,000원' && (await pay('noncovered')) === '70,000원' && (await total()) === '110,000원');
  check('본인 부담 40,000원 표시', (await text('#totalSub')) === '진료비 150,000원 중 본인 부담 40,000원');
  check('확인된 기준만 → 경고·확인필요 없음', (await count('#warnings li')) === 0 && (await hidden('#unverifiedBox')));
  check('세대 비교: 4세대 110,000원(현재), 3세대 120,000원 [확인필요]', (await compare('gen4')) === '110,000원' && (await compare('gen3')) === '120,000원' && (await text('#compare [data-gen="gen3"] small')) === '[확인필요] 기준 포함' && (await count('#compare .is-current[data-gen="gen4"]')) === 1);
  await shot('1-gen4');

  await set('grade', 'tertiary');
  check('상급종합: 급여 최소 공제 2만 → 합계 100,000원', (await pay('covered')) === '30,000원' && (await total()) === '100,000원');
  await set('grade', 'clinic');

  // 3세대
  await set('generation', 'gen3');
  check('3세대: 급여율 선택 보임, 특약 이름 바뀜', !(await hidden('#gen3Rate')) && (await text('#riderLabel')) === '3대 비급여 특약 가입');
  check('3세대 합산 공제 max(1만, 1만+2만)=3만 → 120,000원, [확인필요] 경고', (await total()) === '120,000원' && (await warnings()) === 'unverified_rule' && !(await hidden('#unverifiedBox')));
  await click('input[name="rate"][value="10"]');
  await set('covered', '200,000');
  await set('pharmacy', '15000');
  await set('nc_general', '0');
  check('3세대 10%: 급여 20만 → 18만, 처방 1.5만 → max(8천, 10%) 공제 → 7천, 합계 187,000원', (await pay('covered')) === '180,000원' && (await pay('pharmacy')) === '7,000원' && (await total()) === '187,000원');
  await shot('2-gen3');

  // 4세대 회당 한도, 특약 없음
  await set('generation', 'gen4');
  await set('covered', '0');
  await set('pharmacy', '0');
  await set('nc_mri', '600000');
  check('MRI 60만: 공제 18만 → 42만 → 회당 20만원', (await total()) === '200,000원' && (await warnings()) === 'per_visit_limit,unverified_rule');
  check('[확인필요] 목록에 회당 20만원', (await text('#unverified')).includes('20만원'));
  await click('input[name="rider"]');
  check('비급여 특약 없음 → 0원, 경고', (await total()) === '0원' && (await warnings()) === 'no_rider');
  await click('input[name="rider"]');

  // 입원
  await set('careType', 'inpatient');
  await set('nc_mri', '0');
  await set('covered', '1,000,000');
  await set('nc_general', '2000000');
  check('입원: 처방 칸 숨김, 급여 100만 → 80만, 비급여 200만 → 140만, 합계 2,200,000원', (await hidden('#pharmacyRow')) && (await total()) === '2,200,000원');
  await shot('3-inpatient');

  await set('covered', '12만');
  check('숫자가 아닌 금액 → 계산 안 함, 경고', (await total()) === '0원' && (await warnings()) === 'invalid_amount' && (await count('.sil-empty')) === 1);
  await set('covered', '50,000');
  await set('careType', 'outpatient');
  await set('nc_general', '100,000');

  if (mobile) {
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375);
    check('모바일: 다시 110,000원', (await total()) === '110,000원');
    await evaluate(`document.querySelector('#h-result').scrollIntoView()`);
    await shot('4-mobile');
  }
}
