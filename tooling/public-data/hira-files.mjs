// 심평원 공공데이터 파일(공공데이터포털 파일데이터, CP949 CSV)을 저장소용 자료로 바꾼다. 배포의 seed:import 가 DB에 넣는다.
//  · detail: 의료기관별 상세정보 → data/public-reference/hira-<기준월>/{detail,transit,specialty}.jsonl.gz (0062)
//    쓰는 칸만 남기고 값 모양을 고른다(진료시간 HHMM, 0·빈칸은 정보 없음). 시설정보(병상 수)는 쓰지 않는다.
//  · disease: 상병마스터 → data/public-reference/kcd-<기준일>/disease.jsonl.gz (0063). 한 코드의 첫 이름이 대표, 나머지는 다른 이름.
//  · dept: 병원 진료과목 마스터(요양기호, '내과|정형외과(2)') → dept-<기준월>/dept.jsonl.gz (0064). 과목 이름→코드는 seed:import 가 바꾼다.
//  · facility: 병원정보서비스·약국정보서비스(기본목록) → facility-<기준월>/{hospital,pharmacy}.jsonl.gz (0065)
//  · drug: 의약품 검색용 마스터(품목기준코드·제품명·업체·전문/일반·제형·ATC) → drug-<기준일>/drug.jsonl.gz (0064)
//  · easy: e약은요 설명(easy-drug-download.mjs 로 받은 JSON) → easy-<기준일>/drug_info.jsonl.gz (0067)
//
//   node tooling/public-data/hira-files.mjs detail <YYYY-MM> <세부정보.csv> <교통정보.csv> <전문병원지정분야.csv>
//   node tooling/public-data/hira-files.mjs disease <YYYYMMDD> <상병마스터.csv>
//   node tooling/public-data/hira-files.mjs dept <YYYY-MM> <진료과목마스터.csv>
//   node tooling/public-data/hira-files.mjs drug <YYYYMMDD> <의약품검색용마스터.csv>
//   node tooling/public-data/hira-files.mjs facility <YYYY-MM> <병원정보서비스.csv> <약국정보서비스.csv>
//   node tooling/public-data/hira-files.mjs easy <YYYYMMDD> <e약은요.json.gz>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** 따옴표를 지키는 CSV 읽기(칸 안의 쉼표·줄바꿈·"" 처리) */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += ch;
  }
  if (cell !== '' || row.length) endRow();
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** 머리줄 이름으로 칸을 찾는 레코드 목록 */
export function records(text) {
  const [head, ...body] = parseCsv(text.replace(/^\uFEFF/, ''));
  const names = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ''])));
}

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** 공백 정리. 원본에 섞인 HTML 글자 표기(&nbsp; 등)도 글자로 */
const clean = (s) =>
  (s ?? '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim();

/** 진료시간 칸(900, 1830)을 'HHMM' 으로. 0·빈칸·이상한 값은 null */
export function hhmm(v) {
  const s = clean(v);
  if (!/^\d{3,4}$/.test(s)) return null;
  const n = Number(s);
  if (n <= 0 || n % 100 >= 60 || n > 2400) return null;
  return String(n).padStart(4, '0');
}

const DAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

/** 세부정보 한 줄 → 저장 모양. 요일 배열은 0=일요일 */
export function detailOf(r) {
  const hours = DAYS.map((d) => {
    const open = hhmm(r[`진료시작시간_${d}`]);
    const close = hhmm(r[`진료종료시간_${d}`]);
    return open && close ? [open, close] : null;
  });
  const spaces = clean(r['주차_가능대수']);
  const fee = clean(r['주차_비용 부담여부']).toUpperCase();
  return {
    ykiho: clean(r['암호화요양기호']),
    hours: hours.some(Boolean) ? hours : null,
    lunch: clean(r['점심시간_평일']),
    lunchSat: clean(r['점심시간_토요일']),
    reception: clean(r['접수시간_평일']),
    receptionSat: clean(r['접수시간_토요일']),
    closedSun: clean(r['휴진안내_일요일']),
    closedHoliday: clean(r['휴진안내_공휴일']),
    erDay: clean(r['응급실_주간_운영여부']).toUpperCase() === 'Y',
    erNight: clean(r['응급실_야간_운영여부']).toUpperCase() === 'Y',
    erPhone:
      [r['응급실_주간_전화번호1'], r['응급실_야간_전화번호1'], r['응급실_주간_전화번호2']].map(clean).find(Boolean) ??
      '',
    parkingSpaces: /^\d{1,5}$/.test(spaces) ? Number(spaces) : null,
    parkingFee: fee === 'Y' ? 'paid' : fee === 'N' ? 'free' : null,
    parkingNote: clean(r['주차_기타 안내사항']),
    place: [r['위치_공공건물(장소)명'], r['위치_방향'], r['위치_거리']].map(clean).filter(Boolean).join(' '),
  };
}

export function transitOf(r) {
  return {
    ykiho: clean(r['암호화요양기호']),
    mode: clean(r['교통편명']),
    route: clean(r['노선번호']),
    stop: clean(r['하차지점']),
    direction: clean(r['방향']),
    distance: clean(r['거리']),
    note: clean(r['비고']),
  };
}

export function specialtyOf(r) {
  return { ykiho: clean(r['암호화요양기호']), field: clean(r['검색코드명']) };
}

/**
 * 파일 글자: UTF-8 이면 그대로, 아니면 CP949 로 읽는다. Node 의 euc-kr 은 확장 한글(쾃 등)을 못 읽으므로
 * 그런 글자가 있으면 멈춘다 — 그때는 먼저 UTF-8 로 바꿔서 넣는다(iconv -f CP949 -t UTF-8 원본.csv > 새.csv).
 */
const decode = (path) => {
  const bytes = readFileSync(path);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('euc-kr', { fatal: true }).decode(bytes);
    } catch {
      console.error(
        `${path}: CP949 확장 글자가 있다. 먼저 UTF-8 로 바꿔 주세요: iconv -f CP949 -t UTF-8 원본.csv > 새.csv`,
      );
      process.exit(1);
    }
  }
};
const jsonl = (rows) => gzipSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { level: 9 });

/** 상병마스터 줄들 → 코드별 대표 이름·다른 이름(파일 순서). 코드는 점 없이 대문자 */
export function diseasesOf(rows) {
  const byCode = new Map();
  for (const r of rows) {
    const code = clean(r['상병기호']).toUpperCase().replace('.', '');
    const name = clean(r['한글명']);
    if (!/^[A-Z][0-9A-Z]{2,6}$/.test(code) || !name) continue;
    const cur = byCode.get(code);
    if (!cur) byCode.set(code, { code, name, aliases: [] });
    else if (cur.name !== name && !cur.aliases.includes(name)) cur.aliases.push(name);
  }
  return [...byCode.values()].map((d) => ({ code: d.code, name: d.name, aliases: d.aliases.join(' / ') }));
}

/** 진료과목 마스터 한 줄 → { ykiho, subjects: '내과|정형외과(2)' } (이름 그대로, 빈 과목은 뺀다) */
export function deptOf(r) {
  const subjects = clean(r['진료과목_전문의수'])
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean)
    .join('|');
  return { ykiho: clean(r['암호화요양기호']), subjects };
}

export function drugOf(r) {
  return {
    itemSeq: clean(r['품목기준코드']),
    name: clean(r['한글상품명']),
    company: clean(r['업체명']),
    rxType: clean(r['전문일반구분']),
    form: clean(r['제형구분']),
    atc: clean(r['ATC코드']),
  };
}

/** e약은요 API 한 건 → DB(ref.drug_info) 모양. 설명 칸에 섞인 HTML 태그는 지운다 */
export function easyDrugOf(r) {
  const t = (v) => clean(typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ') : '');
  return {
    itemSeq: t(String(r.itemSeq ?? '')),
    name: t(r.itemName),
    company: t(r.entpName),
    efficacy: t(r.efcyQesitm),
    usage: t(r.useMethodQesitm),
    warning: t(r.atpnWarnQesitm),
    caution: t(r.atpnQesitm),
    interaction: t(r.intrcQesitm),
    sideEffect: t(r.seQesitm),
    storage: t(r.depositMethodQesitm),
  };
}

const num = (v) => {
  const n = Number(clean(v));
  return clean(v) !== '' && Number.isFinite(n) ? n : null;
};
/** 병원·약국 기본목록 한 줄 → DB(ref.medical_facility) 모양. 개설일은 API 와 같은 YYYYMMDD, 좌표 X=경도·Y=위도 */
export function facilityOf(r) {
  const doctors = num(r['총의사수']);
  return {
    ykiho: clean(r['암호화요양기호']),
    name: clean(r['요양기관명']),
    clCd: clean(r['종별코드']),
    clNm: clean(r['종별코드명']),
    sidoCd: clean(r['시도코드']),
    emdong: clean(r['읍면동']),
    address: clean(r['주소']),
    phone: clean(r['전화번호']),
    homepage: clean(r['병원홈페이지']),
    postNo: clean(r['우편번호']),
    openedOn: clean(r['개설일자']).replace(/-/g, ''),
    doctors: doctors === null ? null : Math.trunc(doctors),
    lat: num(r['좌표(Y)']),
    lng: num(r['좌표(X)']),
  };
}

const outDir = (name) => {
  const out = fileURLToPath(new URL(`../../data/public-reference/${name}/`, import.meta.url));
  mkdirSync(out, { recursive: true });
  return out;
};
const usage = () => {
  console.error(
    '사용: node tooling/public-data/hira-files.mjs detail <YYYY-MM> <세부정보.csv> <교통정보.csv> <전문병원지정분야.csv>\n' +
      '      node tooling/public-data/hira-files.mjs disease <YYYYMMDD> <상병마스터.csv>\n' +
      '      node tooling/public-data/hira-files.mjs dept <YYYY-MM> <진료과목마스터.csv>\n' +
      '      node tooling/public-data/hira-files.mjs drug <YYYYMMDD> <의약품검색용마스터.csv>\n' +
      '      node tooling/public-data/hira-files.mjs facility <YYYY-MM> <병원정보서비스.csv> <약국정보서비스.csv>\n' +
      '      node tooling/public-data/hira-files.mjs easy <YYYYMMDD> <e약은요.json.gz>',
  );
  process.exit(2);
};

function main([what, stamp, ...files]) {
  const uniq = (rows, key) => [...new Map(rows.map((r) => [key(r), r])).values()];
  if (what === 'detail') {
    const [detailCsv, transitCsv, specialtyCsv] = files;
    if (!/^\d{4}-\d{2}$/.test(stamp ?? '') || !specialtyCsv) usage();
    const detail = uniq(records(decode(detailCsv)).map(detailOf), (r) => r.ykiho).filter((r) => r.ykiho);
    const transit = records(decode(transitCsv))
      .map(transitOf)
      .filter((r) => r.ykiho && (r.route || r.stop || r.direction));
    const specialty = uniq(records(decode(specialtyCsv)).map(specialtyOf), (r) => `${r.ykiho}|${r.field}`).filter(
      (r) => r.ykiho && r.field,
    );
    const out = outDir(`hira-${stamp}`);
    writeFileSync(out + 'detail.jsonl.gz', jsonl(detail));
    writeFileSync(out + 'transit.jsonl.gz', jsonl(transit));
    writeFileSync(out + 'specialty.jsonl.gz', jsonl(specialty));
    console.log(JSON.stringify({ out, detail: detail.length, transit: transit.length, specialty: specialty.length }));
  } else if (what === 'disease') {
    if (!/^\d{8}$/.test(stamp ?? '') || !files[0]) usage();
    const diseases = diseasesOf(records(decode(files[0])));
    const out = outDir(`kcd-${stamp}`);
    writeFileSync(out + 'disease.jsonl.gz', jsonl(diseases));
    console.log(JSON.stringify({ out, disease: diseases.length }));
  } else if (what === 'dept') {
    if (!/^\d{4}-\d{2}$/.test(stamp ?? '') || !files[0]) usage();
    const depts = uniq(records(decode(files[0])).map(deptOf), (r) => r.ykiho).filter((r) => r.ykiho && r.subjects);
    const out = outDir(`dept-${stamp}`);
    writeFileSync(out + 'dept.jsonl.gz', jsonl(depts));
    console.log(JSON.stringify({ out, dept: depts.length }));
  } else if (what === 'drug') {
    if (!/^\d{8}$/.test(stamp ?? '') || !files[0]) usage();
    const drugs = uniq(records(decode(files[0])).map(drugOf), (r) => r.itemSeq).filter((r) => r.itemSeq && r.name);
    const out = outDir(`drug-${stamp}`);
    writeFileSync(out + 'drug.jsonl.gz', jsonl(drugs));
    console.log(JSON.stringify({ out, drug: drugs.length }));
  } else if (what === 'facility') {
    const [hospitalCsv, pharmacyCsv] = files;
    if (!/^\d{4}-\d{2}$/.test(stamp ?? '') || !pharmacyCsv) usage();
    const read = (path) => uniq(records(decode(path)).map(facilityOf), (r) => r.ykiho).filter((r) => r.ykiho && r.name);
    const hospital = read(hospitalCsv);
    const pharmacy = read(pharmacyCsv);
    const out = outDir(`facility-${stamp}`);
    writeFileSync(out + 'hospital.jsonl.gz', jsonl(hospital));
    writeFileSync(out + 'pharmacy.jsonl.gz', jsonl(pharmacy));
    console.log(JSON.stringify({ out, hospital: hospital.length, pharmacy: pharmacy.length }));
  } else if (what === 'easy') {
    if (!/^\d{8}$/.test(stamp ?? '') || !files[0]) usage();
    const buf = readFileSync(files[0]);
    const { items } = JSON.parse((files[0].endsWith('.gz') ? gunzipSync(buf) : buf).toString('utf8'));
    const drugs = uniq(items.map(easyDrugOf), (r) => r.itemSeq).filter((r) => r.itemSeq && r.name);
    const out = outDir(`easy-${stamp}`);
    writeFileSync(out + 'drug_info.jsonl.gz', jsonl(drugs));
    console.log(JSON.stringify({ out, drug_info: drugs.length }));
  } else usage();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
