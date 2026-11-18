// 실손 계산기 PoC 화면. 계산·기준·경고는 모두 packages/shared/src/silson 엔진이 한다.
import {
  SILSON_GENERATIONS,
  SILSON_GENERATION_LABELS,
  SILSON_WARNING_LABELS,
  calculateSilson,
  type SilsonCareType,
  type SilsonGeneration,
  type SilsonGrade,
  type SilsonInput,
  type SilsonNonCoveredKind,
} from '@bozone/shared';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('form');
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** '50,000' → 50000, 빈칸 → 0, 숫자가 아니면 NaN(엔진이 invalid_amount 로 알린다). */
const amount = (name: string) => {
  const raw = String(new FormData(form).get(name) ?? '').replace(/[\s,원]/g, '');
  if (raw === '') return 0;
  return /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
};

function readInput(generation?: SilsonGeneration): SilsonInput {
  const f = new FormData(form);
  const gen = generation ?? (f.get('generation') as SilsonGeneration);
  const careType = f.get('careType') as SilsonCareType;
  const kinds: SilsonNonCoveredKind[] = ['general', 'manual', 'injection', 'mri'];
  return {
    generation: gen,
    careType,
    grade: f.get('grade') as SilsonGrade,
    coveredSelfPay: amount('covered'),
    pharmacySelfPay: careType === 'outpatient' ? amount('pharmacy') : 0,
    nonCovered: kinds.map((kind) => ({ kind, amount: amount(`nc_${kind}`) })).filter((n) => n.amount !== 0),
    gen3CoveredRate: Number(f.get('rate')) as 10 | 20,
    hasNonCoveredRider: f.get('rider') === 'on',
  };
}

function render() {
  const input = readInput();
  $('gen3Rate').hidden = input.generation !== 'gen3';
  $('pharmacyRow').hidden = input.careType !== 'outpatient';
  $('riderLabel').textContent = input.generation === 'gen3' ? '3대 비급여 특약 가입' : '비급여 특약 가입';

  const r = calculateSilson(input);
  $('totalPayout').textContent = won(r.totalPayout);
  $('totalSub').textContent = `진료비 ${won(r.totalAmount)} 중 본인 부담 ${won(r.totalDeductible)}`;
  $('lines').innerHTML =
    r.lines
      .map(
        (l) => `<tr class="sil-line" data-key="${l.key}">
          <th scope="row">${esc(l.label)}<small>${esc(l.formula)}</small></th>
          <td>${won(l.amount)}</td><td>${won(l.amount - l.payout)}</td><td class="sil-pay">${won(l.payout)}</td></tr>`,
      )
      .join('') || '<tr class="sil-line sil-empty"><td colspan="4">금액을 넣어 주세요.</td></tr>';
  $('warnings').innerHTML = r.warnings.map((w) => `<li data-warning="${w}">${SILSON_WARNING_LABELS[w]}</li>`).join('');
  $('unverifiedBox').hidden = r.unverified.length === 0;
  $('unverified').innerHTML = r.unverified.map((u) => `<li>${esc(u)}</li>`).join('');

  $('compare').innerHTML = SILSON_GENERATIONS.map((g) => {
    const c = calculateSilson(readInput(g));
    return `<div class="sil-compare-item${g === input.generation ? ' is-current' : ''}" data-gen="${g}">
      <span>${SILSON_GENERATION_LABELS[g]}</span><strong>${won(c.totalPayout)}</strong>
      ${c.warnings.includes('unverified_rule') ? '<small>[확인필요] 기준 포함</small>' : ''}</div>`;
  }).join('');
}

form.addEventListener('input', render);
form.addEventListener('change', render);
form.addEventListener('submit', (e) => e.preventDefault());
render();
