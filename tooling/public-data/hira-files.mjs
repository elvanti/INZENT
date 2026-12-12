// 심평원 의료기관별 상세정보 파일(공공데이터포털 파일데이터, CP949 CSV)을 저장소용 자료로 바꾼다.
// 결과: data/public-reference/hira-<기준월>/{detail,transit,specialty}.jsonl.gz — 배포의 seed:import 가 DB(0062)에 넣는다.
// 쓰는 칸만 남기고 값 모양을 고른다(진료시간 HHMM, 0·빈칸은 정보 없음). 시설정보(병상 수)는 쓰지 않는다.
//
//   node tooling/public-data/hira-files.mjs <기준월 YYYY-MM> <세부정보.csv> <교통정보.csv> <전문병원지정분야.csv>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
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

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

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

const decode = (path) => new TextDecoder('euc-kr', { fatal: true }).decode(readFileSync(path));
const jsonl = (rows) => gzipSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { level: 9 });

function main([month, detailCsv, transitCsv, specialtyCsv]) {
  if (!/^\d{4}-\d{2}$/.test(month ?? '') || !specialtyCsv) {
    console.error(
      '사용: node tooling/public-data/hira-files.mjs <YYYY-MM> <세부정보.csv> <교통정보.csv> <전문병원지정분야.csv>',
    );
    process.exit(2);
  }
  const uniq = (rows, key) => [...new Map(rows.map((r) => [key(r), r])).values()];
  const detail = uniq(records(decode(detailCsv)).map(detailOf), (r) => r.ykiho).filter((r) => r.ykiho);
  const transit = records(decode(transitCsv))
    .map(transitOf)
    .filter((r) => r.ykiho && (r.route || r.stop || r.direction));
  const specialty = uniq(records(decode(specialtyCsv)).map(specialtyOf), (r) => `${r.ykiho}|${r.field}`).filter(
    (r) => r.ykiho && r.field,
  );
  const out = fileURLToPath(new URL(`../../data/public-reference/hira-${month}/`, import.meta.url));
  mkdirSync(out, { recursive: true });
  writeFileSync(out + 'detail.jsonl.gz', jsonl(detail));
  writeFileSync(out + 'transit.jsonl.gz', jsonl(transit));
  writeFileSync(out + 'specialty.jsonl.gz', jsonl(specialty));
  console.log(JSON.stringify({ out, detail: detail.length, transit: transit.length, specialty: specialty.length }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
