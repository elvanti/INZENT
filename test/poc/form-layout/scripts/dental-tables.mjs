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
  // 칸: [key, x, kind?, value?, w?, dy?] 배열 또는 그대로 쓸 객체(map·fallbackKey 등)
  columns: cols.map((c) =>
    Array.isArray(c)
      ? (([key, x, kind, value, w, dy]) => ({
          key,
          x,
          ...(w ? { w } : {}),
          ...(dy ? { dy } : {}),
          ...(kind === 'check' ? { kind: 'check', value } : {}),
        }))(c)
      : c,
  ),
});
const CONSERVE = ['direct_filling', 'indirect_filling', 'crown'];
/** 치료명 번호 칸: 대분류 → 양식 번호, 없으면 detail(세부 치료종류) */
const treatNo = (x, map, w) => ({ key: 'category', x, ...(w ? { w } : {}), map, fallbackKey: 'detail' });
const ETC9 = Object.fromEntries(['scaling', 'root_canal', 'extraction', 'bone_graft', 'periodontal', 'imaging', 'tmj', 'sealant', 'other'].map((k) => [k, '9']));
// 한화손해·캐롯: ①아말감 ②GI ③레진 ④인레이·온레이 ⑤크라운 ⑥틀니 ⑦브릿지 ⑧임플란트 ⑨기타
const HANWHA_NO = { ...ETC9, indirect_filling: '4', crown: '5', denture: '6', bridge: '7', implant: '8' };
// KB손해 ⑥치료명: 1 스케일링 … 5 인레이·온레이 6 크라운 7 틀니 8 브릿지 9 임플란트 10 치수 12 영구치발거 16 임플란트치조골이식 19 기타
const KB_NO = { scaling: '1', indirect_filling: '5', crown: '6', denture: '7', bridge: '8', implant: '9', root_canal: '10', extraction: '12', bone_graft: '16', tmj: '19', sealant: '19', other: '19' };
// 현대해상 ②치료명: 1 스케일링 … 5 인레이·온레이 6 크라운 7 틀니 8 브릿지 9 임플란트 10 치수 11 발치 12 X-ray·파노라마
const HYUNDAI_NO = { scaling: '1', indirect_filling: '5', crown: '6', denture: '7', bridge: '8', implant: '9', root_canal: '10', extraction: '11', imaging: '12' };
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
  get carrot_general() {
    return this.hanwha_general;
  },
  samsung_fire: (() => {
    const base = [...tk(106, 138), ['disease_code', 164], ['tooth_no', 217], ['diagnosis_date', 266], ['end_date', 316]];
    return [
      // 치료종류 칸(_boxes.mjs 실측): 급여·크라운·치수(신경). 아말감·레진·인레이 등 재료는 대분류로 못 가려 비워 둔다
      T(1, ['scaling'], [555], [...base, ['coverage', 369.4, 'check', 'covered', undefined, -1.7]]),
      T(1, CONSERVE, [532, 503], [...base, ['category', 454.2, 'check', 'crown', undefined, -8.2]]),
      T(1, ['root_canal'], [481], [...base, ['category', 369.4, 'check', 'root_canal', undefined, -1.1]]),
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
      T(1, ['bone_graft'], [328, 313], [...base, ['category', 98, 'check', 'bone_graft', undefined, -0.5]]),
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
      T(1, CONSERVE, [515, 474, 433], [...base, ['category', 165, 'check', 'crown', undefined, -8.5]]),
      T(1, ['root_canal'], [356, 326, 296], [...base, ['category', 42, 'check', 'root_canal', undefined, -0.5]]),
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
  abl_life: (() => {
    const base = [['disease_code', 385], ['tooth_no', 424], ...ymd('end_date', 492, 520, 548)];
    // □ 가 글자로 잡혀 이름 x 가 곧 상자 x
    const box = (...pairs) => pairs.map(([v, x]) => ['category', x, 'check', v]);
    return [
      T(1, ['imaging'], [558, 541], [...base, ['coverage', 141.4, 'check', 'covered', undefined, -0.8]]),
      T(1, ['scaling'], [524], [...base, ['coverage', 141.4, 'check', 'covered', undefined, -0.8]]),
      T(1, ['periodontal'], [501, 473, 445], [...base, ['coverage', 141.4, 'check', 'covered', undefined, 6]]),
      T(1, ['direct_filling'], [422, 405, 388], base),
      T(1, ['indirect_filling'], [371, 354, 337], base),
      T(1, ['crown', 'root_canal'], [320, 303, 286], [...box(['crown', 141], ['root_canal', 188]), ...base]),
      T(1, [...EXT_PROSTH, 'bone_graft'], [215, 198, 181, 164], [
        ...box(['extraction', 49], ['implant', 89], ['bridge', 129], ['denture', 168], ['bone_graft', 209]),
        ['disease_code', 242],
        ['tooth_no', 293],
        ...ymd('extraction_date', 382, 410, 438),
        ...ymd('end_date', 492, 520, 548),
      ]),
    ];
  })(),
  dongyang_life: (() => {
    const base = [['disease_code', 350], ['tooth_no', 411], ...ymd('end_date', 493, 521, 547)];
    return [
      T(1, ['scaling'], [580, 566], base),
      T(1, ['periodontal'], [552, 537, 523], base),
      T(1, ['imaging'], [509, 495, 481], base),
      T(1, ['direct_filling'], [428, 413, 399, 385], base),
      T(1, ['indirect_filling'], [371, 355, 344, 328], base),
      T(1, ['crown', 'root_canal'], [314, 298, 287, 272], [['category', 101, 'check', 'crown'], ['category', 176, 'check', 'root_canal'], ...base]),
      T(1, EXT_PROSTH, [204, 190, 176, 162], [
        ['category', 49, 'check', 'extraction'],
        ['category', 93, 'check', 'implant'],
        ['category', 148, 'check', 'bridge'],
        ['category', 203, 'check', 'denture'],
        ['disease_code', 248],
        ['tooth_no', 315],
        ...ymd('extraction_date', 386, 411, 437),
        ...ymd('end_date', 495, 521, 547),
      ]),
    ];
  })(),
  db_life: (() => {
    // 치아번호 칸 안에 □영구치(줄 위)·□유치(줄 아래)
    const kind = [
      ['tooth_kind', 383, 'check', 'permanent', undefined, 5],
      ['tooth_kind', 383, 'check', 'primary', undefined, -5],
    ];
    const base = [['disease_code', 321], ...kind, ['tooth_no', 430], ...ymd('end_date', 521, 544, 567)];
    const box = (...pairs) => pairs.map(([v, x]) => ['category', x, 'check', v]);
    return [
      T(1, ['scaling'], [602, 584], [...base, ['coverage', 98.2, 'check', 'covered', undefined, 0]]),
      T(1, ['direct_filling'], [565, 542, 519], base),
      T(1, ['indirect_filling'], [495, 472, 448, 424, 399, 376], base),
      T(1, ['crown', 'root_canal'], [353, 330, 307], [...box(['crown', 97], ['root_canal', 140]), ...base]),
      T(1, ['bone_graft'], [282, 259, 236], base),
      T(1, PROSTH, [171, 151, 130], [
        ...box(['implant', 22], ['bridge', 78], ['denture', 129]),
        ['disease_code', 260],
        ['tooth_no', 338],
        ...ymd('extraction_date', 424, 447, 470),
        ...ymd('end_date', 521, 544, 567),
      ]),
    ];
  })(),
  lina_life: (() => {
    // 질병코드 칸은 □K02·□K05 상자 + 기타( ) 라 코드는 기타 괄호 안에 글자로
    return [
      T(1, ['scaling'], [540], [...ymd('end_date', 294, 318, 344)]),
      T(1, ['imaging'], [524, 507], [...ymd('end_date', 294, 318, 344)]),
      T(1, ['periodontal'], [434, 418, 401], [['tooth_no', 171], ...ymd('end_date', 491, 516, 542)]),
      T(1, ['direct_filling', 'indirect_filling'], [323, 306, 289, 272, 255], [
        ['disease_code', 112, undefined, undefined, 26],
        ['tooth_no', 164],
        ...ymd('end_date', 485, 512, 542),
      ]),
      // 한 줄에 치수완료일·크라운 장착일 두 날짜: 치수완료 ← 치료시작일, 최종장착 ← 치료종료일
      T(1, ['crown', 'root_canal'], [187, 170, 154, 137], [
        ['disease_code', 160, undefined, undefined, 25],
        ['tooth_no', 209],
        ...ymd('start_date', 341, 365, 391),
        ...ymd('end_date', 485, 512, 542),
      ]),
      // 2쪽: 치과치료확인서(임플란트·브릿지·틀니) — 영구치 발치·보철·골이식
      T(2, ['extraction'], [323, 306, 289], [
        ['category', 46, 'check', 'extraction'],
        ['disease_code', 215],
        ['tooth_no', 268],
        ...ymd('extraction_date', 366, 394, 423),
      ]),
      T(2, PROSTH, [272, 255, 238], [
        ['category', 46, 'check', 'implant'],
        ['category', 89, 'check', 'bridge'],
        ['category', 128, 'check', 'denture'],
        ['disease_code', 215],
        ['tooth_no', 268],
        ...ymd('extraction_date', 366, 394, 423),
        ...ymd('end_date', 485, 512, 542),
      ]),
      T(2, ['bone_graft'], [221, 203], [['category', 46, 'check', 'bone_graft'], ['disease_code', 215], ['tooth_no', 268], ...ymd('end_date', 485, 512, 542)]),
    ];
  })(),
  nh_life: (() => {
    const box = (...pairs) => pairs.map(([v, x]) => ['category', x, 'check', v]);
    const base = [
      ['tooth_kind', 290, 'check', 'permanent'],
      ['tooth_kind', 323, 'check', 'primary'],
      ['disease_code', 355],
      ['tooth_no', 387],
      ...ymd('diagnosis_date', 439, 459, 478),
      ...ymd('end_date', 509, 528, 547),
    ];
    return [
      T(1, EXT_PROSTH, [591, 575, 559, 543], [
        ...box(['extraction', 40], ['implant', 73], ['bridge', 121], ['denture', 162]),
        ['tooth_kind', 206, 'check', 'permanent'],
        ['tooth_kind', 247, 'check', 'primary'],
        ['disease_code', 299],
        ['tooth_no', 356],
        ['extraction_date', 418, undefined, undefined, 60],
        ...ymd('end_date', 506, 527, 547),
      ]),
      T(1, ['scaling'], [452], base),
      T(1, ['periodontal'], [432, 406, 380], base),
      T(1, ['imaging'], [354, 328, 302], base),
      T(1, ['crown', 'root_canal'], [282, 269, 256], [...box(['crown', 82], ['root_canal', 135]), ...base]),
      T(1, ['direct_filling'], [243, 230, 217], base),
      T(1, ['indirect_filling'], [204, 191, 178], base),
    ];
  })(),
  im_life: (() => {
    const base = [['disease_code', 281], ['tooth_no', 358], ...ymd('diagnosis_date', 434, 456, 478), ...ymd('end_date', 522, 544, 566)];
    return [
      T(1, ['direct_filling'], [580, 565, 550, 534], base),
      T(1, ['indirect_filling'], [519, 504, 489, 473], base),
      T(1, ['crown', 'root_canal'], [458, 443, 428, 412], base),
      // "□ 발치 □ 임플란트 □ 브릿지 □ 틀니" 한 덩어리 글자 — 상자 x 는 미리보기로 맞춤
      T(1, EXT_PROSTH, [315, 300, 285, 270], [
        ['category', 18, 'check', 'extraction'],
        ['category', 56, 'check', 'implant'],
        ['category', 113, 'check', 'bridge'],
        ['category', 158, 'check', 'denture'],
        ['disease_code', 283],
        ['tooth_no', 360],
        ...ymd('extraction_date', 434, 456, 478),
        ...ymd('end_date', 521, 543, 565),
      ]),
      T(1, ['bone_graft'], [196, 167, 136], [['disease_code', 283], ['tooth_no', 361], ...ymd('diagnosis_date', 435, 457, 480), ...ymd('end_date', 523, 545, 567)]),
      T(1, ['imaging'], [110], [['disease_code', 283], ['tooth_no', 361], ...ymd('diagnosis_date', 435, 457, 480), ...ymd('end_date', 523, 545, 567)]),
    ];
  })(),
  fubonhyundai_life: (() => {
    const box = (...pairs) => pairs.map(([v, x]) => ['category', x, 'check', v]);
    const dates = [...ymd('diagnosis_date', 424, 448, 472), ...ymd('end_date', 510, 534, 558)];
    const base = [['disease_code', 228], ['tooth_no', 314], ...dates];
    return [
      T(1, ['scaling'], [586], base),
      T(1, ['periodontal'], [561, 535], base),
      T(1, ['imaging'], [505, 475], base),
      T(1, ['direct_filling', 'indirect_filling'], [446, 417, 388, 359], base),
      T(1, ['crown', 'root_canal'], [336, 319, 302, 285, 268], [...box(['crown', 77], ['root_canal', 116]), ...base]),
      T(1, EXT_PROSTH, [207, 190, 173, 156, 139], [
        ...box(['extraction', 31], ['implant', 63], ['bridge', 109], ['denture', 149]),
        ['disease_code', 228],
        ['tooth_no', 314],
        ...ymd('extraction_date', 424, 448, 472),
        ...ymd('end_date', 510, 534, 558),
      ]),
    ];
  })(),
  hana_life: (() => {
    // 날짜 칸에 년월일 인쇄 없음 → 글자로. 1쪽 충전·크라운·치수, 2쪽 스케일링·치주·발거·보철
    const base = [['disease_code', 309], ['tooth_no', 369], ['end_date', 444, undefined, undefined, 70]];
    return [
      T(1, ['direct_filling', 'indirect_filling'], [466, 446, 426, 406, 386, 366, 347], base),
      T(1, ['crown'], [283, 263, 243], base),
      T(1, ['root_canal'], [177, 157, 137], base),
      T(2, ['scaling'], [633, 613, 593], base),
      T(2, ['periodontal', 'bone_graft'], [526, 506, 487], [...cats(['bone_graft', 129]), ...base]),
      T(2, ['extraction'], [421, 401, 381], [['category', 55, 'check', 'extraction'], ['disease_code', 309], ['tooth_no', 369], ['extraction_date', 444, undefined, undefined, 70]]),
      T(2, PROSTH, [361, 341, 322], [...cats(['implant', 66], ['bridge', 146], ['denture', 227]), ...base]),
    ];
  })(),
  chubb_life: (() => {
    const base = [['tooth_no', 85], ['disease_code', 139], ...ymd('end_date', 501, 523, 546)];
    const prosth = [...base, ...ymd('extraction_date', 253, 276, 298)];
    return [
      T(1, ['direct_filling', 'indirect_filling'], [503, 483, 463, 443, 423, 404], base),
      T(1, ['crown'], [384, 363, 344], base),
      T(1, ['denture'], [324, 304], prosth),
      T(1, ['bridge'], [285, 264, 245], prosth),
      T(1, ['implant'], [225, 205, 185], prosth),
    ];
  })(),
  heungkuk_life: (() => {
    const base = [['disease_code', 381], ['tooth_no', 439], ...ymd('end_date', 502, 527, 552)];
    return [
      T(1, ['imaging'], [559, 542], base),
      T(1, ['scaling'], [526, 509], base),
      T(1, ['periodontal'], [492, 475, 458], base),
      T(1, ['direct_filling'], [441, 424, 408], base),
      T(1, ['indirect_filling'], [391, 374, 357], base),
      T(1, ['crown', 'root_canal'], [340, 323, 306], [...cats(['crown', 153], ['root_canal', 239]), ...base]),
      // 종류가 칸 머리(발치·임플란트·브릿지·틀니·임플란트치조골이식) → 체크는 머리 가운데
      T(1, [...EXT_PROSTH, 'bone_graft'], [206, 189, 172, 155], [
        ['category', 50, 'check', 'extraction'],
        ['category', 97, 'check', 'implant'],
        ['category', 149, 'check', 'bridge'],
        ['category', 197, 'check', 'denture'],
        ['category', 248, 'check', 'bone_graft'],
        ['disease_code', 283],
        ['tooth_no', 343],
        ...ymd('extraction_date', 410, 434, 459),
        ...ymd('end_date', 501, 526, 551),
      ]),
    ];
  })(),
  // 메리츠·하나손해: 같은 양식 계열(치아번호·질병코드·진료행위코드 칸이 앞). □ 가 글자로 잡혀 이름 x 가 상자
  meritz_fire: (() => {
    const box = (v, x, dy) => ['category', x, 'check', v, undefined, dy];
    const ext = [['tooth_no', 50], ['disease_code', 110], ['procedure_code', 158], ...ymd('extraction_date', 432, 452, 471), ...ymd('end_date', 503, 523, 542)];
    const cons = [['tooth_no', 54], ['disease_code', 109], ...ymd('diagnosis_date', 425, 445, 464), ...ymd('end_date', 503, 523, 542)];
    const etc = [['tooth_no', 124], ['disease_code', 158], ['procedure_code', 201], ...ymd('diagnosis_date', 435, 455, 474), ...ymd('end_date', 506, 526, 545)];
    return [
      T(1, ['extraction'], [624, 612, 600, 588], ext),
      T(1, PROSTH, [576, 564, 552, 540], [box('denture', 202), box('bridge', 240), box('implant', 285), ...ext]),
      T(1, ['bone_graft'], [528, 516, 504, 492], [box('bone_graft', 202), ...ext]),
      T(1, ['direct_filling', 'indirect_filling'], [392, 370], cons),
      T(1, ['crown', 'root_canal'], [348, 326], [box('crown', 205, 5), box('root_canal', 317, 5), ...cons]),
      T(1, ['scaling'], [255], [box('scaling', 244), ...etc]),
      T(1, ['periodontal'], [234], [box('periodontal', 244, 5), ...etc]),
      T(1, ['imaging'], [212, 196], [box('imaging', 244), ...etc]),
      T(1, ['sealant'], [179], [box('sealant', 244), ...etc]),
    ];
  })(),
  hana_insurance: (() => {
    const box = (v, x, dy) => ['category', x, 'check', v, undefined, dy];
    const ext = [['tooth_no', 47], ['disease_code', 105], ['procedure_code', 151], ...ymd('extraction_date', 444, 463, 482), ...ymd('end_date', 518, 537, 557)];
    const cons = [['tooth_no', 47], ['disease_code', 105], ...ymd('diagnosis_date', 435, 457, 479), ...ymd('end_date', 513, 534, 556)];
    const etc = [['tooth_no', 111], ['disease_code', 144], ['procedure_code', 186], ...ymd('diagnosis_date', 438, 460, 482), ...ymd('end_date', 513, 534, 556)];
    return [
      T(1, ['extraction'], [615, 602, 589, 576], ext),
      T(1, PROSTH, [564, 551, 538, 525], [box('denture', 199), box('bridge', 235), box('implant', 278), ...ext]),
      T(1, ['bone_graft'], [513, 500, 487, 474], [box('bone_graft', 199), ...ext]),
      T(1, ['direct_filling', 'indirect_filling'], [380, 354], cons),
      T(1, ['crown', 'root_canal'], [329, 303], [box('crown', 199, 6), box('root_canal', 325, 6), ...cons]),
      T(1, ['scaling'], [235], [box('scaling', 227), ...etc]),
      T(1, ['periodontal'], [215], [box('periodontal', 227, 7), ...etc]),
      T(1, ['imaging'], [197, 184], [box('imaging', 227), ...etc]),
      T(1, ['sealant'], [171], [box('sealant', 227), ...etc]),
    ];
  })(),
  lotte_insurance: (() => {
    const base = [['disease_code', 305], ['tooth_no', 367], ...ymd('diagnosis_date', 426, 448, 470), ...ymd('end_date', 501, 523, 545)];
    const kind = (p, q) => [
      ['tooth_kind', p, 'check', 'permanent'],
      ['tooth_kind', q, 'check', 'primary'],
    ];
    return [
      T(1, ['scaling'], [547, 529], [...base, ['coverage', 101.2, 'check', 'covered', undefined, -1.8]]),
      // 보존치료 칸 하나가 두 줄(아말감·GI / 인레이·온레이·레진·크라운): 줄마다 따로
      T(1, ['direct_filling'], [510, 472, 436], base),
      T(1, ['indirect_filling', 'crown'], [492, 457, 418], [...base, ['category', 248.4, 'check', 'crown', undefined, -2.4]]),
      T(1, ['root_canal'], [399, 381], [...base, ['category', 101.2, 'check', 'root_canal', undefined, -1.1]]),
      // "□발치 □임플란트 □브릿지 □틀니" 한 덩어리 글자 — 상자 x 는 미리보기로 맞춤
      T(1, EXT_PROSTH, [312, 295, 278], [
        ['category', 55, 'check', 'extraction'],
        ['category', 87, 'check', 'implant'],
        ['category', 135, 'check', 'bridge'],
        ['category', 175, 'check', 'denture'],
        ...kind(218, 261),
        ['disease_code', 299],
        ['tooth_no', 359],
        ...ymd('extraction_date', 416, 438, 461),
        ...ymd('end_date', 501, 523, 545),
      ]),
      T(1, ['tmj', 'other', 'sealant', 'bone_graft', 'periodontal', 'imaging'], [170], [
        ['detail', 92, undefined, undefined, 120],
        ...kind(223, 261),
        ['disease_code', 300],
        ['tooth_no', 360],
        ...ymd('end_date', 501, 523, 545),
      ]),
    ];
  })(),
  // 한화손해·캐롯(같은 양식): 대분류 구분 없는 치료 표 8줄. 치료명 칸에는 세부 치료종류, 발거여부 상자는 발치일 때
  hanwha_general: [
    T(1, null, [431, 411, 392, 372, 352, 332, 312, 292], [
      ['tooth_no', 40],
      treatNo(113, HANWHA_NO, 62),
      ['disease_code', 182],
      ['diagnosis_date', 238, undefined, undefined, 52],
      ['start_date', 293, undefined, undefined, 56],
      ['end_date', 354, undefined, undefined, 52],
      ['category', 420, 'check', 'extraction'],
      ['extraction_date', 456, undefined, undefined, 56],
    ], 6),
  ],
  heungkuk_fire: (() => {
    // 3-1 한 칸이 두 줄(위: 영구치·아말감/GI·레진/인레이, 아래: 유치·크라운·치수) → 줄 기준은 날짜 줄, 위·아래 상자는 dy
    const c = (v, x, dy) => ['category', x, 'check', v, undefined, dy];
    const k = (up, down) => [
      ['tooth_kind', 36, 'check', 'permanent', undefined, up],
      ['tooth_kind', 36, 'check', 'primary', undefined, down],
    ];
    const etc = [['tooth_no', 87], ['disease_code', 133], ...ymd('diagnosis_date', 438, 456, 474), ...ymd('end_date', 512, 530, 547)];
    return [
      T(1, [...CONSERVE, 'root_canal'], [498, 473, 448], [
        ...k(5, -6),
        c('direct_filling', 178, 5),
        c('indirect_filling', 275, 5),
        c('crown', 178, -6),
        c('root_canal', 213, -6),
        ['tooth_no', 87],
        ['disease_code', 133],
        ...ymd('diagnosis_date', 372, 389, 407),
        ...ymd('end_date', 438, 456, 474),
      ]),
      T(1, EXT_PROSTH, [374, 353, 332], [
        ...k(6, -5),
        c('extraction', 178),
        c('implant', 210),
        c('bridge', 254),
        c('denture', 292),
        ['tooth_no', 87],
        ['disease_code', 133],
        ...ymd('diagnosis_date', 372, 389, 407),
        ...ymd('extraction_date', 438, 456, 474),
        ...ymd('end_date', 511, 529, 547),
      ]),
      T(1, ['scaling'], [259], etc),
      T(1, ['imaging'], [238], etc),
      T(1, ['periodontal'], [217], etc),
      T(1, ['bone_graft'], [196], etc),
      T(1, ['tmj', 'sealant', 'other'], [175], etc),
    ];
  })(),
  // 신한EZ: 삼성화재와 같은 구성(스케일링/보존/치수 · 영상/발치/치주 · 임플란트/브릿지/틀니 · 기타). "□ 영구치 □ 유치" 한 덩어리
  shinhan_ez: (() => {
    const k = (p, q) => [
      ['tooth_kind', p, 'check', 'permanent'],
      ['tooth_kind', q, 'check', 'primary'],
    ];
    const a = [...k(87, 123), ['disease_code', 152], ['tooth_no', 207], ['diagnosis_date', 254, undefined, undefined, 44], ['end_date', 300, undefined, undefined, 56]];
    const b = [...k(91, 127), ['disease_code', 158], ['tooth_no', 212], ['diagnosis_date', 254, undefined, undefined, 40], ['end_date', 296, undefined, undefined, 56], ['procedure_code', 504]];
    return [
      // 치료종류 □ 는 글자(3.4pt) — 진한 화소 덩어리로 실측
      T(1, ['scaling'], [578], [...a, ['coverage', 363.4, 'check', 'covered', undefined, 4.8]]),
      T(1, CONSERVE, [553, 527], [...a, ['category', 434.9, 'check', 'crown', undefined, -6.5]]),
      T(1, ['root_canal'], [502], [...a, ['category', 363.6, 'check', 'root_canal', undefined, -1.6]]),
      T(1, ['imaging'], [424, 409], b),
      T(1, ['extraction'], [394, 378], b),
      T(1, ['periodontal'], [361, 350], b),
      T(1, PROSTH, [276, 260, 245], [
        ['category', 80, 'check', 'implant'],
        ['category', 122, 'check', 'bridge'],
        ['category', 157, 'check', 'denture'],
        ...k(197, 232),
        ['disease_code', 273],
        ['tooth_no', 342],
        ['diagnosis_date', 410, undefined, undefined, 56],
        ['end_date', 480, undefined, undefined, 60],
      ]),
      T(1, ['tmj', 'sealant', 'bone_graft', 'other'], [172], [
        ['detail', 85, undefined, undefined, 105],
        ...k(197, 233),
        ['disease_code', 273],
        ['tooth_no', 341],
        ['end_date', 471, undefined, undefined, 60],
      ]),
    ];
  })(),
  nh_insurance: (() => {
    const base = [['disease_code', 352], ['tooth_no', 415], ...ymd('end_date', 492, 520, 548)];
    return [
      T(1, ['scaling'], [480, 466], base),
      T(1, ['periodontal'], [451, 438, 425], base),
      T(1, ['imaging'], [412, 398, 384], base),
      T(1, ['direct_filling'], [371, 356, 343], base),
      T(1, ['indirect_filling'], [330, 316, 302], base),
      T(1, ['crown', 'root_canal'], [289, 275, 262], [...cats(['crown', 115], ['root_canal', 180]), ...base]),
      T(1, EXT_PROSTH, [199, 185, 170], [
        ...cats(['extraction', 54], ['implant', 96], ['bridge', 153], ['denture', 204]),
        ['disease_code', 236],
        ['tooth_no', 305],
        ...ymd('extraction_date', 383, 411, 440),
        ...ymd('end_date', 487, 515, 543),
      ]),
    ];
  })(),
  // KB손해: 대분류 구분 없는 표 10줄(① 치아 ② 내원 시 상태 ③ 진단확정일 ④ 진단명 ⑤ 수술명/⑥ 치료명 ⑦ 시작 ⑧ 종료 ⑨ 발거 ⑩ 기타). 날짜는 글자로
  kb_insurance: [
    T(1, null, [611, 594, 576, 559, 543, 525, 508, 492, 474, 457], [
      ['tooth_no', 25, undefined, undefined, 44],
      ['diagnosis_date', 140, undefined, undefined, 52],
      ['disease_code', 196, undefined, undefined, 52],
      treatNo(278, KB_NO, 30),
      ['start_date', 308, undefined, undefined, 64],
      ['end_date', 375, undefined, undefined, 64],
      ['extraction_date', 447, undefined, undefined, 64],
    ], 6),
  ],
  // 현대해상 6쪽: 대분류 구분 없는 5줄, 줄마다 치료기간이 시작일(위)·종료일(아래) 두 줄
  hyundai_marine: [
    T(6, null, [434, 409, 384, 359, 334], [
      ['tooth_no', 37, undefined, undefined, 28],
      ['diagnosis_date', 112, undefined, undefined, 42],
      ['disease_code', 157, undefined, undefined, 45],
      treatNo(210, HYUNDAI_NO, 68),
      ['extraction_date', 280, undefined, undefined, 48],
      ['start_date', 404, undefined, undefined, 60],
      ['end_date', 404, undefined, undefined, 60, -12],
    ], 6),
  ],
  lina_general: (() => {
    const etc = [['disease_code', 253, undefined, undefined, 60], ['tooth_no', 359, undefined, undefined, 75], ['end_date', 496, undefined, undefined, 60]];
    return [
      T(1, ['scaling'], [619], [['category', 78, 'check', 'scaling'], ...etc]),
      T(1, ['extraction'], [607, 594], [['category', 78, 'check', 'extraction'], ...etc]),
      T(1, ['root_canal'], [581, 568], etc),
      T(1, ['imaging'], [555, 542], etc),
      T(1, ['periodontal'], [530, 519], [['category', 78, 'check', 'periodontal'], ...etc]),
      // 충전: 칸 하나가 세 줄(아말감·골드인레이 / GI·기타인레이 / 레진·크라운) → 가운데 줄 기준, 크라운 상자는 아래 줄
      T(1, ['direct_filling', 'indirect_filling', 'crown'], [442, 403, 364, 325], [['category', 100, 'check', 'crown', undefined, -11], ...etc]),
      // 보철: 칸 하나가 네 줄(임플란트 / 브릿지 / 틀니 / 재식립)
      T(1, PROSTH, [247, 211, 175], [
        ['category', 48, 'check', 'implant', undefined, 12],
        ['category', 48, 'check', 'bridge', undefined, 4],
        ['category', 48, 'check', 'denture', undefined, -4],
        ['disease_code', 253, undefined, undefined, 60],
        ['tooth_no', 332, undefined, undefined, 80],
        ['extraction_date', 428, undefined, undefined, 56],
        ['end_date', 497, undefined, undefined, 56],
      ]),
    ];
  })(),
  // ── 스캔 3곳(글자 없음): render.mjs 격자 이미지(2.667~2.689 px/pt)에서 줄·칸 위치를 잼
  aig_general: (() => {
    const box = (v, x) => ['category', x, 'check', v];
    const kind = [
      ['tooth_kind', 36, 'check', 'permanent'],
      ['tooth_kind', 77, 'check', 'primary'],
    ];
    const base = [['tooth_no', 110, undefined, undefined, 26], ['disease_code', 138, undefined, undefined, 40], ...ymd('diagnosis_date', 428, 449, 470), ...ymd('end_date', 512, 534, 554)];
    const etc = [['tooth_no', 110, undefined, undefined, 26], ['disease_code', 138, undefined, undefined, 40], ...ymd('diagnosis_date', 428, 449, 470), ...ymd('end_date', 512, 534, 554)];
    return [
      T(1, ['direct_filling', 'indirect_filling'], [566, 548, 529], [...kind, box('indirect_filling', 188), box('direct_filling', 236), ...base]),
      T(1, EXT_PROSTH, [462, 444, 425], [
        ...kind,
        box('extraction', 179),
        box('implant', 231),
        box('bridge', 275),
        box('denture', 310),
        ['tooth_no', 106, undefined, undefined, 24],
        ['disease_code', 132, undefined, undefined, 40],
        ...ymd('diagnosis_date', 360, 381, 402),
        ...ymd('extraction_date', 436, 457, 479),
        ...ymd('end_date', 512, 534, 554),
      ]),
      T(1, ['bone_graft'], [344, 321], etc),
      T(1, ['crown', 'root_canal'], [299, 281, 262], [box('crown', 185), box('root_canal', 277), ...etc]),
      T(1, ['scaling'], [244], etc),
      T(1, ['imaging'], [226, 207, 189], etc),
      T(1, ['periodontal'], [170, 152], etc),
    ];
  })(),
  db_insurance: (() => {
    const box = (v, x, dy) => ['category', x, 'check', v, undefined, dy];
    const base = [['disease_code', 270, undefined, undefined, 60], ['tooth_no', 333, undefined, undefined, 45], ...ymd('diagnosis_date', 404, 429, 454), ...ymd('end_date', 490, 516, 541)];
    return [
      T(1, ['imaging'], [570], base),
      T(1, ['scaling'], [555], base),
      T(1, ['periodontal'], [539, 524], base),
      T(1, ['bone_graft'], [509, 494], base),
      T(1, ['direct_filling'], [447, 432, 417, 402, 386], base),
      T(1, ['indirect_filling'], [371, 356, 340], base),
      T(1, ['crown', 'root_canal'], [325, 310, 295], [box('crown', 104), box('root_canal', 148), ...base]),
      // 줄마다 두 줄(위: 단순·정교·완전매복 발치 / 아래: 임플란트·재식립·브릿지·틀니)
      T(1, EXT_PROSTH, [232, 206, 180, 155, 129], [
        box('extraction', 33, 5),
        box('implant', 33, -6),
        box('bridge', 159, -6),
        box('denture', 199, -6),
        ['disease_code', 228, undefined, undefined, 40],
        ['tooth_no', 274, undefined, undefined, 42],
        ...ymd('diagnosis_date', 338, 361, 386),
        ...ymd('extraction_date', 415, 438, 463),
        ...ymd('end_date', 492, 515, 540),
      ]),
    ];
  })(),
  miraeasset_life: (() => {
    const box = (v, x) => ['category', x, 'check', v];
    // 날짜 칸에 년월일 인쇄 없음 → 글자로
    const base = [
      ['disease_code', 268, undefined, undefined, 55],
      ['tooth_no', 327, undefined, undefined, 50],
      ['diagnosis_date', 382, undefined, undefined, 60],
      ['start_date', 445, undefined, undefined, 60],
      ['end_date', 508, undefined, undefined, 60],
    ];
    return [
      T(1, CONSERVE, [541, 521, 500, 480, 458, 437], [box('direct_filling', 41), box('indirect_filling', 123), box('crown', 166), ...base], 6),
      T(1, ['root_canal'], [417, 396, 375], [box('root_canal', 132), ...base], 6),
      T(1, EXT_PROSTH, [310, 290, 269, 248], [box('extraction', 49), box('implant', 104), box('bridge', 150), ...base], 6),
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
