// 생명 청구서의 보상(지급) 안내 수신 방법 체크칸 → field.notice_methods 체크 항목(2026-11-29).
//   node scripts/notice-add.mjs <repo 루트>
// 칸 좌표(왼쪽 아래 x,y, 폭 w, 높이 h)는 원본 PDF 화소로 잰 값(_bbox.mjs·_row.mjs). 체크는 칸 가운데, 크기 min(최대, 0.85·짧은 변).
// 값: sms(문자·알림톡·모바일·스마트안내) email mail(우편) fax phone(전화·유선·전화+모바일) decline(미신청·거부·거절·아니오)
// 안내 줄이 여럿이면(지급지연·지급내역, 심사과정·손해사정결과) 같은 선택을 모두에 찍는다. 신청/미신청만 있는 진행단계 문자 줄은 비운다.
// 이미 field.notice_methods 가 있는 배치는 건드리지 않는다. 안내 방법 칸이 없는 양식: fubonhyundai_life.
import fs from 'node:fs';

const B = (x, y, w, h = w) => ({ x, y, w, h });
const row = (y, h, w, pairs) => pairs.map(([v, x]) => [v, B(x, y, w, h)]);
export const NOTICE = {
  // 글자 층 없는 그림 양식(칸 찾기 findBox 로 잼)
  'life/aia_life': { page: 1, boxes: [['sms', B(149.6, 547.9, 7.3, 8)], ['mail', B(149.6, 536.0, 7.3, 8)]] },
  'life/hanwha_life': { page: 1, boxes: [['sms', B(308.4, 309.4, 8.3, 7.5)], ['email', B(385.2, 309.2, 8, 7.8)], ['mail', B(429.5, 309.2, 8)], ['decline', B(479.1, 309.2, 8)]] },
  'life/shinhyup_mutual': { page: 1, boxes: row(494.9, 6.3, 5.8, [['decline', 155.6], ['sms', 233.7], ['mail', 352.1]]) },
  'life/abl_life': { page: 1, boxes: [
    ...row(459.7, 9.3, 11.5, [['email', 109.5], ['sms', 152.3], ['mail', 234], ['phone', 271.3], ['decline', 333.5]]),
    ...row(437.1, 9.3, 11.5, [['email', 109.5], ['sms', 152.3], ['mail', 234], ['phone', 271.3]]),
  ] },
  'life/chubb_life': { page: 1, boxes: [['sms', B(110.9, 475.9, 6.3)], ['phone', B(172.2, 475.6, 6.3, 6.6)]] },
  'life/db_life': { page: 1, boxes: row(203.5, 8.5, 8.5, [['sms', 370.3], ['decline', 530.8]]) },
  'life/dongyang_life': { page: 1, boxes: row(495.1, 6.6, 6.2, [
    ['decline', 123.3], ['email', 164.6], ['sms', 206.0], ['mail', 265.5],
    ['decline', 374.0], ['email', 415.3], ['sms', 456.7], ['mail', 516.2],
  ]) },
  'life/hana_life': { page: 2, boxes: row(355.5, 15.6, 13.4, [['decline', 143.7], ['mail', 211.3], ['email', 278.7], ['phone', 346.3], ['sms', 413.9]]) },
  'life/heungkuk_life': { page: 1, max: 55, boxes: row(643, 91, 93, [['sms', 944], ['mail', 1235], ['email', 1524], ['decline', 1854]]) },
  'life/im_life': { page: 1, boxes: row(337.6, 6.6, 6.4, [['decline', 111.6], ['fax', 178.8], ['email', 291.9], ['sms', 499.1], ['mail', 536.8]]) },
  'life/kb_life': { page: 1, boxes: [...row(370.4, 7.8, 7.8, [['sms', 130.3], ['email', 193.7], ['mail', 239.7]]), ['phone', B(275.9, 370.7, 8)]] },
  'life/kdb_life': { page: 1, boxes: [['sms', B(392.5, 510.2, 9)], ['mail', B(434.5, 510.2, 9.2)], ['email', B(476.9, 510.2, 9.2)], ['decline', B(530.4, 510.2, 9)]] },
  'life/kyobo_life': { page: 1, boxes: row(335.6, 10.5, 10.5, [['sms', 109.7], ['email', 196.0], ['mail', 263.1], ['decline', 321.0]]) },
  'life/lina_life': { page: 1, boxes: row(467.9, 7, 7, [['sms', 159.0], ['mail', 222.9], ['phone', 258.9], ['decline', 294.6]]) },
  'life/metlife': { page: 1, boxes: row(361.8, 8.3, 8.3, [['sms', 94.8], ['email', 163.7], ['phone', 211.1], ['mail', 249.5]]) },
  'life/mg_saemaeul': { page: 1, boxes: row(140.1, 7.1, 7.1, [['sms', 462.7], ['decline', 525.7]]) },
  'life/miraeasset_life': { page: 1, boxes: [...row(364.3, 6.8, 6.8, [['mail', 278.4], ['email', 321.5]]), ...row(353.3, 6.8, 6.8, [['sms', 278.4], ['decline', 321.2]])] },
  'life/nh_life': { page: 1, boxes: row(321.2, 12.9, 11.7, [['sms', 101.9], ['email', 215.9], ['mail', 267.0], ['decline', 371.1]]) },
  'life/post_office': { page: 1, boxes: row(586.5, 7.3, 7, [['sms', 162.5], ['mail', 277.5], ['decline', 310.7]]) },
  'life/samsung_life': { page: 1, boxes: row(303.1, 7.8, 7.6, [['sms', 238.7], ['email', 350.7], ['mail', 405.7]]) },
  'life/shinhan_life': { page: 1, boxes: row(339.2, 7.5, 7.3, [['sms', 104.8], ['email', 204.3], ['mail', 264.8], ['decline', 319.3]]) },
  'life/suhyup_mutual': { page: 1, boxes: row(253.6, 6.6, 6.3, [['sms', 244.1], ['decline', 280.6]]) },
  'life/thek_mutual': { page: 1, boxes: row(493.9, 9, 8.3, [['sms', 205.6], ['email', 322.0], ['mail', 408.1], ['decline', 484.9]]) },
  // 손해(2026-11-29). 안내 방법 칸이 없는 양식: aig_general·kakaopay_insurance·heungkuk_fire(기재란만)·db_insurance(모집인 문자안내뿐)
  // 메리츠·NH·KB·하나·예별은 문자가 기본이고 '추가' 안내 방법 칸만 있다. 신한EZ '기타'는 비운다.
  'non_life/hyundai_marine': { page: 1, boxes: row(495.0, 6.6, 6.0, [['sms', 131.8], ['phone', 178.5], ['mail', 225.5], ['email', 272.7], ['decline', 334.7]]) },
  'non_life/samsung_fire': { page: 1, boxes: row(593.8, 5.3, 5.1, [['sms', 195.3], ['email', 239.0], ['fax', 276.5], ['phone', 331.4], ['mail', 369.1]]) },
  'non_life/lina_general': { page: 1, boxes: row(507.5, 7.8, 7.3, [['sms', 149.8], ['email', 189.2], ['phone', 405.6], ['mail', 465.2], ['decline', 498.5]]) },
  'non_life/shinhan_ez': { page: 1, boxes: row(594.0, 7.1, 6.6, [['sms', 229.9], ['email', 290.7], ['phone', 337.1], ['mail', 372.6]]) },
  'non_life/yebyeol_general': { page: 1, boxes: row(597.7, 6.3, 5.5, [['email', 154.9], ['fax', 207.7], ['mail', 279.2]]) },
  'non_life/hanwha_general': { page: 1, boxes: row(637.3, 11.1, 10.7, [['sms', 128.4], ['mail', 224.0], ['email', 280.9]]) },
  'non_life/hana_insurance': { page: 1, boxes: [['fax', B(145.2, 566.6, 7.5, 8.8)], ['email', B(342.2, 566.1, 9.2, 9.7)], ['mail', B(145.2, 549.6, 7.5, 8.8)]] },
  'non_life/kb_insurance': { page: 1, boxes: row(528.9, 19.9, 19.9, [['fax', 22.9], ['email', 97.3], ['mail', 179.2]]) },
  'non_life/lotte_insurance': { page: 1, boxes: row(522.1, 11.9, 11.0, [['sms', 318.6], ['phone', 369.4], ['mail', 426.3], ['email', 481.2]]) },
  'non_life/meritz_fire': { page: 1, boxes: row(601.3, 8, 7.8, [['email', 99.9], ['fax', 286.8], ['phone', 423.9]]) },
  'non_life/nh_insurance': { page: 1, boxes: row(530.5, 14.1, 14.1, [['email', 155.4], ['fax', 326.2], ['phone', 449.3]]) },
};

const r1 = (v) => Math.round(v * 10) / 10;
export function items({ page, max = 10, boxes }) {
  return boxes.map(([value, b]) => {
    const size = r1(Math.min(max, Math.min(b.w, b.h) * 0.85));
    return { source: 'field.notice_methods', kind: 'check', page, x: r1(b.x + (b.w - size) / 2), y: r1(b.y + b.h / 2 - 0.525 * size), value, size };
  });
}

const root = process.argv[2];
if (root) {
  const fmt = (it) => '    ' + JSON.stringify(it).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
  for (const [key, spec] of Object.entries(NOTICE)) {
    const file = `${root}/data/claim-forms/${key}/v1.json`;
    let s = fs.readFileSync(file, 'utf8');
    if (s.includes('"field.notice_methods"')) { console.log(key, '이미 있음'); continue; }
    const add = items(spec);
    const i = s.lastIndexOf('\n  ]');
    s = s.slice(0, i) + ',\n' + add.map(fmt).join(',\n') + s.slice(i);
    JSON.parse(s);
    fs.writeFileSync(file, s);
    console.log(key, add.length);
  }
}
