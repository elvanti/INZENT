// 식약처 e약은요(의약품개요정보) 전체를 한 번 받아 JSON 파일로 남긴다. 사람 PC 에서 한 번 돌리는 도구다.
// 서버는 주 1회 cron(jobs public:refresh, 0068)으로 같은 API 를 부른다. 이 도구는 첫 자료를 파일로 넣을 때 쓴다.
// 받은 파일은 hira-files.mjs easy 로 data/public-reference/easy-<기준일>/ 에 넣는다.
// 저장소의 다른 코드를 쓰지 않아 이 파일만 따로 복사해 돌려도 된다(Node 18 이상).
//
//   node easy-drug-download.mjs [출력파일]          (기본: e약은요-<오늘>.json.gz, gzip 으로 줄여 올리기 쉽게)
//
// 인증키(공공데이터포털 일반 인증키, Encoding·Decoding 어느 쪽이든)는 환경 변수 DATA_GO_KR_KEY 나 실행 중 입력으로 받는다.
// 명령 인자로 받지 않는 것은 셸 기록에 남지 않게 하려는 것이다. 키·요청 주소는 화면·파일에 쓰지 않는다.
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const URL_BASE = 'https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList';
const PAGE = 100; // 이 API 의 한 쪽 최대
const TRIES = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 응답 본문 → { items, total }. 키 오류 등은 json 을 달라고 해도 XML 로 오므로 그 원인 코드를 오류로 */
export function parsePage(body) {
  if (body.trimStart().startsWith('<')) {
    const code = /<returnReasonCode>([^<]*)</.exec(body)?.[1] ?? /<resultCode>([^<]*)</.exec(body)?.[1] ?? 'xml';
    throw new Error(`API 오류(원인 코드 ${code}). 인증키·활용 신청 승인을 확인하세요`);
  }
  const root = JSON.parse(body);
  const header = root.header ?? root.response?.header;
  if (header?.resultCode !== undefined && header.resultCode !== '00')
    throw new Error(`API 오류(원인 코드 ${header.resultCode}: ${header.resultMsg ?? ''})`);
  const b = root.body ?? root.response?.body;
  if (!b) throw new Error('응답 모양을 모르겠습니다');
  const raw = b.items;
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [].concat(raw.item ?? []) : [];
  return { items, total: Number(b.totalCount) || 0 };
}

async function fetchPage(key, page) {
  const q = new URLSearchParams({ ServiceKey: key, pageNo: String(page), numOfRows: String(PAGE), type: 'json' });
  for (let t = 1; ; t++) {
    let why;
    try {
      const res = await fetch(`${URL_BASE}?${q}`, { signal: AbortSignal.timeout(60_000) });
      const body = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parsePage(body);
    } catch (e) {
      // 오류 메시지·원인에 요청 주소(키 포함)가 섞일 수 있어 원인 이름만 남기고 원래 오류는 넘기지 않는다
      const msg = e instanceof Error ? e.message : '';
      why = /^(API 오류|HTTP |응답 모양)/.test(msg) ? msg : (e?.cause?.code ?? e?.name ?? '연결 실패');
    }
    if (t >= TRIES || why.startsWith('API 오류')) throw new Error(`${page}쪽 받기 실패: ${why}`);
    console.error(`  ${page}쪽 다시 시도(${t}/${TRIES - 1}): ${why}`);
    await sleep(2000 * t);
  }
}

async function readKey() {
  let key = process.env.DATA_GO_KR_KEY?.trim();
  if (!key) {
    // 입력한 키가 화면·스크롤백에 남지 않게, 프롬프트만 직접 쓰고 readline 의 메아리는 버린다
    process.stdout.write('공공데이터포털 인증키(입력은 보이지 않습니다): ');
    const muted = new Writable({ write: (_c, _e, done) => done() });
    const rl = createInterface({ input: process.stdin, output: muted, terminal: Boolean(process.stdin.isTTY) });
    key = (await rl.question('')).trim();
    rl.close();
    process.stdout.write('\n');
  }
  if (!key) throw new Error('인증키가 없습니다');
  // Encoding 키(%2B 등)를 넣어도 URLSearchParams 가 다시 인코딩하므로 먼저 풀어 둔다
  return key.includes('%') ? decodeURIComponent(key) : key;
}

async function main([outArg]) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(/-/g, '');
  const out = outArg ?? `e약은요-${today}.json.gz`;
  const key = await readKey();
  const first = await fetchPage(key, 1);
  if (!first.total) throw new Error('전체 건수가 0입니다');
  const pages = Math.ceil(first.total / PAGE);
  console.log(`전체 ${first.total}건, ${pages}쪽`);
  const items = [...first.items];
  for (let p = 2; p <= pages; p++) {
    const { items: got } = await fetchPage(key, p);
    items.push(...got);
    if (p % 10 === 0 || p === pages) console.log(`  ${p}/${pages}쪽 (${items.length}건)`);
    await sleep(200);
  }
  const unique = [...new Map(items.map((i) => [String(i.itemSeq ?? ''), i])).values()].filter((i) => i.itemSeq);
  if (unique.length < first.total * 0.98)
    throw new Error(`받은 건수(${unique.length})가 전체(${first.total})보다 많이 적습니다. 다시 돌려 주세요`);
  const json = JSON.stringify({ fetchedOn: today, totalCount: first.total, items: unique });
  writeFileSync(out, out.endsWith('.gz') ? gzipSync(json) : json);
  console.log(`완료: ${out} (${unique.length}건)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : '실패');
    process.exit(1);
  });
