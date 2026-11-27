// 치과치료확인서 세부 치료 표(field.treatments → kind table) 배치. 양식마다 표 구역(치료 대분류 묶음)별로 줄 기준선 y·칸 x 를 적는다.
//   node scripts/dental-tables.mjs <data/claim-forms/dental 디렉터리>   — 각 v1.json 의 table 항목을 이 정의로 바꿔 쓴다
// 좌표는 scripts/rows.mjs(같은 줄 글자 묶음)로 잰 칸 이름 위치 기준. □ 가 글자로 안 잡히는 체크는 이름 x - 9.
// '치료일(장착일)' 한 칸뿐인 양식은 end_date(치료종료일·최종 장착일)를 찍는다.
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'field.treatments';
/** 치아구분 체크(영구치·유치 이름 x) */
const tk = (perm, prim) => [
  ['tooth_kind', perm - 9, 'check', 'permanent'],
  ['tooth_kind', prim - 9, 'check', 'primary'],
];
/** 표 하나: match(치료 대분류 목록), rows(줄 y), cols([key, x, kind?, value?, w?]) */
const T = (page, match, rows, cols, size = 7) => ({
  source: SRC,
  kind: 'table',
  page,
  rows,
  size,
  ...(match ? { match: { key: 'category', in: match } } : {}),
  columns: cols.map(([key, x, kind, value, w]) => ({
    key,
    x,
    ...(w ? { w } : {}),
    ...(kind === 'check' ? { kind: 'check', value } : {}),
  })),
});
const CONSERVE = ['direct_filling', 'indirect_filling', 'crown'];
const PROSTH = ['implant', 'bridge', 'denture'];
const EXT_PROSTH = ['extraction', ...PROSTH];
/** "년 월 일"이 인쇄된 날짜 칸: 년·월·일 글자 x 앞에 숫자(연 4자리·월일 2자리, 7pt) */
const ymd = (key, y, m, d) => [
  [`${key}.year`, y - 17],
  [`${key}.month`, m - 9],
  [`${key}.day`, d - 9],
];
/** 대분류 체크(이름 x 목록: [값, 이름 x]) */
const cats = (...pairs) => pairs.map(([v, x]) => ['category', x - 9, 'check', v]);

export const TABLES = {
  samsung_fire: (() => {
    const base = [...tk(106, 138), ['disease_code', 164], ['tooth_no', 217], ['diagnosis_date', 266], ['end_date', 316]];
    return [
      T(1, ['scaling'], [555], base),
      T(1, CONSERVE, [532, 503], base),
      T(1, ['root_canal'], [481], base),
      T(1, ['imaging'], [424, 409], [...base, ['procedure_code', 505]]),
      T(1, ['extraction'], [394, 380], [...base, ['procedure_code', 505]]),
      T(1, ['periodontal'], [364, 352], [...base, ['procedure_code', 505]]),
      T(1, PROSTH, [281, 266, 251], [
        ['category', 96, 'check', 'implant'],
        ['category', 139, 'check', 'bridge'],
        ['category', 177, 'check', 'denture'],
        ...tk(233, 264),
        ['disease_code', 300],
        ['tooth_no', 362],
        ['extraction_date', 418],
        ['end_date', 470],
      ]),
      T(1, ['bone_graft'], [171], [['tooth_no', 132], ['detail', 206, undefined, undefined, 60]]),
    ];
  })(),
  shinhan_life: (() => {
    const base = [['disease_code', 380], ['tooth_no', 438], ...ymd('end_date', 519, 537, 553)];
    return [
      T(1, ['scaling'], [507], base),
      T(1, ['imaging'], [483], base),
      T(1, ['periodontal'], [462, 444, 426], base),
      T(1, ['direct_filling'], [408, 390, 372], base),
      T(1, ['indirect_filling'], [354, 336, 318], base),
      T(1, ['crown', 'root_canal'], [300, 282, 264], [...cats(['crown', 140], ['root_canal', 179]), ...base]),
      T(1, EXT_PROSTH, [202, 184, 167], [
        ...cats(['extraction', 59], ['implant', 95], ['bridge', 148], ['denture', 192]),
        ['disease_code', 241],
        ['tooth_no', 317],
        ...ymd('extraction_date', 400, 425, 449),
        ...ymd('end_date', 502, 528, 551),
      ]),
    ];
  })(),
  samsung_life: (() => {
    const base = [['disease_code', 387], ['tooth_no', 442], ...ymd('end_date', 512, 535, 557)];
    return [
      T(1, ['imaging'], [572, 560, 544, 529], base),
      T(1, ['scaling'], [512, 500], base),
      T(1, ['periodontal'], [476, 446], base),
      T(1, ['direct_filling'], [424, 402], base),
      T(1, ['indirect_filling'], [388, 373], base),
      T(1, ['crown', 'root_canal'], [357, 345], [...cats(['root_canal', 108], ['crown', 174]), ...base]),
      T(1, ['bone_graft'], [328, 313], base),
      T(1, EXT_PROSTH, [243, 228], [
        ...cats(['extraction', 80], ['implant', 115], ['bridge', 163], ['denture', 202]),
        ['disease_code', 271],
        ['tooth_no', 334],
        ...ymd('extraction_date', 404, 427, 450),
        ...ymd('end_date', 511, 534, 557),
      ]),
      // 5. 발치(어린이보험 특약) — 위 표가 차면 이어서
      T(1, ['extraction'], [158, 143], [['disease_code', 355], ['tooth_no', 418], ...ymd('extraction_date', 511, 534, 557)]),
    ];
  })(),
  hanwha_life: (() => {
    const base = [['disease_code', 376], ['tooth_no', 443], ...ymd('end_date', 507, 532, 556)];
    return [
      T(1, ['imaging'], [536, 520, 505, 489], base),
      T(1, ['scaling'], [474, 458], base),
      T(1, ['periodontal'], [443, 427, 412], base),
      T(1, ['direct_filling'], [396, 381, 365], base),
      T(1, ['indirect_filling'], [350, 334, 319], base),
      T(1, ['crown', 'root_canal'], [303, 288, 272], [...cats(['crown', 115], ['root_canal', 181]), ...base]),
      // 발치·보철: 종류가 칸 머리(발치·임플란트·브릿지·틀니·재식립·치조골이식)라 체크는 머리 가운데
      T(1, [...EXT_PROSTH, 'bone_graft'], [202, 185, 168, 152], [
        ['category', 45, 'check', 'extraction'],
        ['category', 85, 'check', 'implant'],
        ['category', 128, 'check', 'bridge'],
        ['category', 168, 'check', 'denture'],
        ['category', 252, 'check', 'bone_graft'],
        ['disease_code', 285],
        ['tooth_no', 349],
        ...ymd('extraction_date', 412, 436, 461),
        ...ymd('end_date', 507, 532, 556),
      ]),
    ];
  })(),
  kyobo_life: (() => {
    const dates = [...ymd('diagnosis_date', 355, 374, 393), ...ymd('start_date', 434, 453, 472), ...ymd('end_date', 513, 532, 551)];
    const base = [['disease_code', 224], ['tooth_no', 291], ...dates];
    return [
      T(1, CONSERVE, [515, 474, 433], base),
      T(1, ['root_canal'], [356, 326, 296], base),
      T(1, EXT_PROSTH, [226, 196, 166], [
        ...cats(['extraction', 54], ['implant', 89], ['bridge', 140], ['denture', 183]),
        ['disease_code', 224],
        ['tooth_no', 291],
        ...ymd('diagnosis_date', 355, 374, 393),
        ...ymd('extraction_date', 434, 453, 472),
        ...ymd('end_date', 513, 532, 551),
      ]),
    ];
  })(),
  kb_life: (() => {
    const base = [['disease_code', 276], ['tooth_no', 345], ...ymd('diagnosis_date', 414, 443, 472), ...ymd('end_date', 506, 536, 565)];
    return [
      T(1, ['direct_filling'], [503, 489, 475, 461], base),
      T(1, ['indirect_filling'], [446, 432, 418, 404], base),
      T(1, ['crown', 'root_canal'], [390, 376, 362, 347, 333, 319], [...cats(['crown', 96], ['root_canal', 139]), ...base]),
      T(1, EXT_PROSTH, [248, 234, 220, 205], [
        ...cats(['extraction', 34], ['implant', 70], ['bridge', 120], ['denture', 162]),
        ['disease_code', 276],
        ['tooth_no', 345],
        ...ymd('extraction_date', 414, 443, 472),
        ...ymd('end_date', 506, 536, 565),
      ]),
    ];
  })(),
  kdb_life: (() => {
    const base = [['disease_code', 283], ['tooth_no', 391], ...ymd('end_date', 495, 521, 548)];
    return [
      T(1, ['direct_filling'], [558, 538, 519, 499, 479], base),
      T(1, ['indirect_filling'], [460, 441, 421, 401, 382], base),
      T(1, ['crown', 'root_canal'], [362, 343, 323, 304, 284], [...cats(['crown', 117], ['root_canal', 163]), ...base]),
      T(1, EXT_PROSTH, [217, 198, 178, 158, 138], [
        ...cats(['extraction', 59], ['implant', 117], ['bridge', 167], ['denture', 209]),
        ['disease_code', 231],
        ['tooth_no', 307],
        ...ymd('extraction_date', 393, 419, 446),
        ...ymd('end_date', 495, 521, 548),
      ]),
    ];
  })(),
  aia_life: (() => {
    const base = [['disease_code', 335], ['tooth_no', 381], ...ymd('diagnosis_date', 441, 459, 477), ...ymd('end_date', 510, 529, 547)];
    return [
      T(1, ['scaling'], [511, 499], base),
      T(1, ['periodontal'], [484, 467, 450, 433], base),
      T(1, ['direct_filling', 'indirect_filling'], [416, 399, 382, 365], base),
      T(1, ['crown', 'root_canal'], [348, 330, 314, 297], [...cats(['crown', 128], ['root_canal', 168]), ...base]),
      T(1, EXT_PROSTH, [217, 200, 183, 166, 149], [
        ...cats(['extraction', 56], ['implant', 89], ['bridge', 137], ['denture', 178]),
        ['disease_code', 206],
        ['tooth_no', 260],
        ...ymd('diagnosis_date', 340, 358, 377),
        ...ymd('extraction_date', 425, 443, 462),
        ...ymd('end_date', 510, 529, 547),
      ]),
    ];
  })(),
};

const dir = process.argv[2];
if (dir) {
  for (const [code, tables] of Object.entries(TABLES)) {
    const f = path.join(dir, code, 'v1.json');
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    j.fieldMap = [...j.fieldMap.filter((it) => it.kind !== 'table'), ...tables];
    fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
    console.log(`${code}: 표 ${tables.length}개, ${tables.reduce((n, t) => n + t.rows.length, 0)}줄`);
  }
}
