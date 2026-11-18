// 보험사 로고(공식 홈페이지 아이콘)를 public/logos/ 에 받고 public/logos/logos.json(id → 파일)을 쓴다.
//   npm run logos
// 로고는 각 보험사 상표다. 사용·배포 여부를 팀이 정하기 전까지 커밋하지 않는다(.gitignore).
// shortcut: 홈페이지 아이콘(apple-touch-icon·favicon)을 쓴다. 정식 CI 파일을 받으면 public/logos 에 넣고 logos.json 만 고친다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITES = {
  'samsung-fire': 'www.samsungfire.com', 'hyundai-marine': 'www.hi.co.kr', 'db-insurance': 'www.idbins.com',
  'kb-insurance': 'www.kbinsure.co.kr', 'meritz-fire': 'www.meritzfire.com', 'hanwha-general': 'www.hwgeneralins.com',
  'lotte-insurance': 'www.lotteins.co.kr', 'heungkuk-fire': 'www.heungkukfire.co.kr', 'nh-fire': 'www.nhfire.co.kr',
  'hana-insurance': 'www.hanainsure.co.kr', 'aig-general': 'www.aig.co.kr', 'lina-general': 'www.chubb.com',
  'yebyeol-general': 'www.mggeneralins.com',
  'samsung-life': 'www.samsunglife.com', 'hanwha-life': 'www.hanwhalife.com', 'kyobo-life': 'www.kyobo.com',
  'shinhan-life': 'www.shinhanlife.co.kr', 'nh-life': 'www.nhlife.co.kr', 'tongyang-life': 'www.myangel.co.kr',
  'mirae-life': 'life.miraeasset.com', 'kb-life': 'www.kblife.co.kr', 'db-life': 'www.idblife.com',
  'heungkuk-life': 'www.heungkuklife.co.kr', 'lina-life': 'www.lina.co.kr', metlife: 'www.metlife.co.kr',
  'aia-life': 'www.aia.co.kr', 'kdb-life': 'www.kdblife.co.kr', 'im-life': 'www.imlifeins.co.kr',
  'abl-life': 'www.abllife.co.kr', 'hana-life': 'www.hanalife.co.kr', 'ibk-pension': 'www.ibki.co.kr',
  'fubon-hyundai-life': 'www.fubonhyundai.com', 'chubb-life': 'www.chubblife.co.kr', 'cardif-life': 'www.cardif.co.kr',
  'epost-life': 'www.epostlife.go.kr', 'mg-kfcc': 'www.kfcc.co.kr', suhyup: 'www.suhyup.co.kr', 'cu-mutual': 'www.cu.co.kr',
  'axa-general': 'www.axa.co.kr', carrot: 'www.carrotins.com', 'kakaopay-ins': 'kakaopayinscorp.co.kr',
  'shinhan-ez': 'www.shinhanez.co.kr', lifeplanet: 'www.lifeplanet.co.kr',
};

// 홈페이지가 스크립트로 아이콘을 그려서 자동으로는 못 찾는 곳: 실제 브라우저로 열어 찾은 주소.
const DIRECT = {
  'im-life': 'https://www.imlifeins.co.kr/favicon.ico',
  'mg-kfcc': 'https://kfcc.in.or.kr/inuploads/officesite/kfcc/logo.png',
};
// 홈페이지에서 못 받으면 더 볼 주소.
const MORE_HOSTS = {
  'lotte-insurance': ['lotteins.co.kr', 'lottero.lotteins.co.kr'], 'mirae-life': ['www.miraeasset.com'],
  'im-life': ['www.dgbfnlife.com', 'fgs.imlifeins.co.kr'], 'epost-life': ['www.epost.go.kr', 'epostlife.go.kr'],
  'mg-kfcc': ['kfcc.in.or.kr', 'www.kfcc.co.kr'], suhyup: ['ins.suhyup.co.kr', 'www.suhyup-bank.com'], 'cu-mutual': ['www.cu.co.kr', 'cu.co.kr'],
};
// 그래도 없으면 같은 그룹 로고를 쓴다. 다른 회사 이름이 박힌 로고(삼성생명·DB생명)는 빌리지 않는다.
const SAME_GROUP = {
  'hanwha-general': 'hanwha-life',
  'heungkuk-life': 'heungkuk-fire', 'nh-life': 'nh-fire', 'chubb-life': 'lina-general',
};

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'logos');
fs.mkdirSync(OUT, { recursive: true });
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };

async function get(url) {
  try {
    const res = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(10000) });
    return res.ok ? { buf: Buffer.from(await res.arrayBuffer()), url: res.url } : null;
  } catch {
    return null;
  }
}

/** 그림 종류와 가로 크기. 모르는 형식이면 null. */
function inspect(buf) {
  if (buf.subarray(1, 4).toString() === 'PNG') return { ext: 'png', w: buf.readUInt32BE(16) };
  if (buf.readUInt32BE(0) === 0x00000100) {
    // ICO 는 그림 여러 장을 담는다. 첫 장만 보면 16px 로 잡혀 버려지므로 가장 큰 장의 가로를 쓴다(0 = 256).
    const n = buf.readUInt16LE(4);
    let w = 0;
    for (let i = 0; i < n && 6 + 16 * i < buf.length; i++) w = Math.max(w, buf[6 + 16 * i] || 256);
    return { ext: 'ico', w };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) return { ext: 'jpg', w: 64 }; // shortcut: JPEG 크기는 안 읽는다
  if (buf.subarray(0, 4).toString() === 'GIF8') return { ext: 'gif', w: buf.readUInt16LE(6) };
  if (/<svg[\s>]/i.test(buf.subarray(0, 2000).toString())) return { ext: 'svg', w: 999 };
  return null;
}

/** 홈페이지 HTML 의 아이콘 링크. 큰 것(apple-touch-icon)부터. */
function iconLinks(html, base) {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const pick = (re) => links.filter((l) => re.test(l)).map((l) => l.match(/href=["']([^"']+)/i)?.[1]).filter(Boolean);
  return [...pick(/rel=["'][^"']*apple-touch-icon/i), ...pick(/rel=["'](shortcut )?icon["']/i)].map((h) => new URL(h, base).href);
}

async function candidates(host) {
  const home = await get(`https://${host}/`);
  return [
    ...(home ? iconLinks(home.buf.toString('utf8'), home.url) : []),
    `https://${host}/apple-touch-icon.png`,
    `https://www.google.com/s2/favicons?domain=${host}&sz=128`,
    `https://www.google.com/s2/favicons?domain=${host.replace(/^www\./, '')}&sz=128`,
    `https://${host}/favicon.ico`,
  ];
}

const manifest = {};
for (const [id, host] of Object.entries(SITES)) {
  let best = null;
  for (const h of [host, ...(MORE_HOSTS[id] ?? [])]) {
    for (const url of [...(DIRECT[id] ? [DIRECT[id]] : []), ...(await candidates(h))]) {
      const r = await get(url);
      const info = r && inspect(r.buf);
      if (info && info.w >= 32 && (!best || info.w > best.w)) best = { ...info, buf: r.buf, url };
      if (best && best.w >= 120) break;
    }
    if (best) break;
  }
  for (const f of fs.readdirSync(OUT)) if (f.startsWith(`${id}.`)) fs.rmSync(path.join(OUT, f));
  if (!best) {
    console.log(`SKIP  ${id} (${host}) — 아이콘 없음`);
    continue;
  }
  const file = `${id}.${best.ext}`;
  fs.writeFileSync(path.join(OUT, file), best.buf);
  manifest[id] = file;
  console.log(`OK    ${id} ${best.w}px ${best.url}`);
}
for (const [id, sibling] of Object.entries(SAME_GROUP)) {
  if (!manifest[id] && manifest[sibling]) {
    manifest[id] = manifest[sibling];
    console.log(`GROUP ${id} ← ${sibling}`);
  }
}
for (const id of Object.keys(SITES)) if (!manifest[id]) console.log(`BADGE ${id}: 로고 없음, 이름 글자 배지로 표시`);
fs.writeFileSync(path.join(OUT, 'logos.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`\n${Object.keys(manifest).length}/${Object.keys(SITES).length} 저장`);
