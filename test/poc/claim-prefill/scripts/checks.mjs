// 고객 자동 채움 PoC 점검 항목.
const q = (s) => JSON.stringify(s);
export async function runChecks({ evaluate, check, sleep, shot, mobile }) {
  const click = async (sel) => {
    await evaluate(`document.querySelector(${q(sel)})?.click()`);
    await sleep(80);
  };
  const text = (sel) => evaluate(`document.querySelector(${q(sel)})?.textContent ?? ''`);
  const set = async (sel, v) => {
    await evaluate(`(() => { const el = document.querySelector(${q(sel)}); el.value = ${q(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(80);
  };
  const row = (role) => text(`#parties tr[data-role="${role}"]`);

  await set('#insured', 'kid');
  await set('#accident', '2026-11-10');
  await click('#prefillBtn');
  check('미성년 판정', (await text('#context')).includes('미성년'), await text('#context'));
  check('피보험자 이름·전화 숫자만', (await row('insured')).includes('김하늘') && (await row('insured')).includes('01055556666'), await row('insured'));
  check('친권자(부) = 김민준', (await row('guardian_father')).includes('김민준'), await row('guardian_father'));
  check('친권자(모) = 이서연, 주민번호 암호문 복사 없음', (await row('guardian_mother')).includes('이서연') && (await row('guardian_mother')).includes('복사 안 함'), await row('guardian_mother'));
  check('계약자 = 피보험자와 동일', (await row('contractor')).includes('피보험자와 동일'), await row('contractor'));
  await shot('01-prefill');

  await set('#insured', 'adult');
  await set('#accident', '2026-11-10');
  await click('#prefillBtn');
  check('성인 → 친권자 칸 없음', !(await text('#parties')).includes('친권자'), await text('#context'));

  await set('#insured', 'kid');
  await click('#prefillBtn');
  await set('#editPhone', '010-9999-0000');
  await click('#applyEdit');
  await click('#prefillBtn');
  check('직접 고친 전화는 덮어쓰지 않고 충돌 안내', (await row('insured')).includes('01099990000') && (await text('#conflicts')).includes('전화'), await text('#conflicts'));

  await set('#insured', 'orphan');
  await click('#prefillBtn');
  check('관계 "부모"뿐이면 친권자 안내', (await text('#notices')).includes('부모'), await text('#notices'));
  await shot('02-notices');

  await mobile();
  check('모바일 375px 가로 스크롤 없음', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await shot('03-mobile');
}
