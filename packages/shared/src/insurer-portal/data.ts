// 보험사 통합 설계포털 데이터. 출처: "보험사 통합 설계포털 모듈 구축 및 앱 병합 작업계획서"(2026-11-17).
// 미검증: 주소·번호는 계획서에 적힌 그대로이며 실제 응답·통화 확인을 하지 않았다. 바뀌면 이 파일만 고친다.

export const INSURER_CATEGORIES = ['nonlife', 'life', 'mutual_digital'] as const;
export type InsurerCategory = (typeof INSURER_CATEGORIES)[number];

export const INSURER_CATEGORY_LABELS: Record<InsurerCategory, string> = {
  nonlife: '손해보험사',
  life: '생명보험사',
  mutual_digital: '공제·디지털',
};

export interface PortalLink {
  label: string;
  url: string;
}

/** 화면에 그대로 보여 줄 번호. `~3`·괄호 메모가 붙을 수 있다. 전화 링크는 `telHref` 로 만든다. */
export interface PortalNumber {
  label: string;
  number: string;
}

export interface Insurer {
  id: string;
  category: InsurerCategory;
  name: string;
  /** 설계페이지(GA 전산). 첫 항목이 대표 주소. */
  design: PortalLink[];
  /** 약관 확인(상품공시실·공식). */
  policy: PortalLink[];
  /** 대표·인콜·전산 헬프데스크. */
  phones: PortalNumber[];
  /** 청구 팩스. 없으면 faxNote 로 접수 방법을 안내한다. */
  fax: PortalNumber[];
  faxNote?: string;
}

const L = (label: string, url: string): PortalLink => ({ label, url });
const N = (label: string, number: string): PortalNumber => ({ label, number });
const tel = (main: string, inCall?: string, helpDesk?: string): PortalNumber[] => [
  N('대표', main),
  ...(inCall ? [N('인콜', inCall)] : []),
  ...(helpDesk ? [N('전산', helpDesk)] : []),
];
const VIRTUAL = '콜센터 상담 후 가상번호 부여';

export const KNIA_DISCLOSURE = L('손해보험협회 공시실', 'https://consumer.knia.or.kr/disclosure.do');
export const KLIA_DISCLOSURE = L('생명보험협회 공시실', 'https://www.klia.or.kr/');

export const INSURERS: readonly Insurer[] = [
  // ── 손해보험사 13
  {
    id: 'samsung-fire',
    category: 'nonlife',
    name: '삼성화재',
    design: [L('설계전산', 'https://erp.samsungfire.com')],
    policy: [
      L('상품공시실', 'https://www.samsungfire.com/vh/page/VH.HPIF0103.do'),
      L('공식', 'https://www.samsungfire.com'),
    ],
    phones: tel('1588-5114', '1566-0553', '1899-5005'),
    fax: [N('청구', '0505-162-0872')],
  },
  {
    id: 'hyundai-marine',
    category: 'nonlife',
    name: '현대해상',
    design: [L('설계전산', 'https://sp.hi.co.kr')],
    policy: [L('공식/상품공시실', 'https://www.hi.co.kr/serviceAction.do')],
    phones: tel('1588-5656', '1577-3223', '02-2628-4567'),
    fax: [N('청구', '0507-774-6060')],
  },
  {
    id: 'db-insurance',
    category: 'nonlife',
    name: 'DB손해보험',
    design: [L('설계전산', 'https://www.mdbins.com')],
    policy: [L('상품공시실', 'https://www.idbins.com/FWMAIV1534.do'), L('공식', 'https://www.idbins.com')],
    phones: tel('1588-0100', '1566-0757', '02-2262-1241'),
    fax: [N('청구', '0505-181-4862')],
  },
  {
    id: 'kb-insurance',
    category: 'nonlife',
    name: 'KB손해보험',
    design: [
      L('설계전산', 'http://sales.kbinsure.co.kr/'),
      L('통합전산', 'https://nsales.kbinsure.co.kr/eus/ch/ch_index.jsp'),
    ],
    policy: [L('상품공시실', 'https://www.kbinsure.co.kr/CG802030001.ec'), L('공식', 'https://www.kbinsure.co.kr/')],
    phones: tel('1544-0114', '1544-0019', '1544-8119'),
    fax: [N('청구', '0505-136-6500')],
  },
  {
    id: 'meritz-fire',
    category: 'nonlife',
    name: '메리츠화재',
    design: [L('설계전산', 'https://sales.meritzfire.com/')],
    policy: [
      L('상품공시실', 'https://www.meritzfire.com/disclosure/product-announcement/product-list.do?vMode=PC'),
      L('공식', 'https://www.meritzfire.com/'),
    ],
    phones: tel('1566-7711', '1577-7711', '02-3786-2777'),
    fax: [N('청구', '0505-021-3400'), N('청구(대체)', '0505-021-3500')],
  },
  {
    id: 'hanwha-general',
    category: 'nonlife',
    name: '한화손해보험',
    design: [L('설계전산', 'https://portal.hwgeneralins.com/')],
    policy: [L('공식/상품공시실', 'https://www.hwgeneralins.com/')],
    phones: tel('1566-8000', '1670-1882', '02-316-0111'),
    fax: [N('청구', '0502-779-1004'), N('청구(대체)', '02-779-1004')],
  },
  {
    id: 'lotte-insurance',
    category: 'nonlife',
    name: '롯데손해보험',
    design: [L('설계전산', 'https://lottero.lotteins.co.kr')],
    policy: [L('공식/상품공시실', 'https://lotteins.co.kr')],
    phones: [...tel('1588-3344', '1600-5182', '02-3455-3984'), N('전산(대체)', '1599-8260')],
    fax: [N('청구', '0507-333-9999')],
  },
  {
    id: 'heungkuk-fire',
    category: 'nonlife',
    name: '흥국화재',
    design: [L('설계전산', 'https://sales.heungkukfire.co.kr/'), L('업라이드', 'http://upride.heungkukfire.co.kr')],
    policy: [L('공식/상품공시실', 'https://www.heungkukfire.co.kr/')],
    phones: tel('1688-1688', '1688-6997', '031-786-8088'),
    fax: [N('청구', '0504-800-0700')],
  },
  {
    id: 'nh-fire',
    category: 'nonlife',
    name: 'NH농협손해보험',
    design: [L('설계전산', 'https://ss.nhfire.co.kr/'), L('전산포털', 'https://www.nhfire.co.kr/fc/fd.nhfire')],
    policy: [L('공식/상품공시실', 'https://www.nhfire.co.kr/')],
    phones: tel('1644-9000', '1644-9600', '1644-0090'),
    fax: [N('청구', '0505-060-7000')],
  },
  {
    id: 'hana-insurance',
    category: 'nonlife',
    name: '하나손해보험',
    design: [L('설계전산', 'https://sfa.saleshana.com/')],
    policy: [
      L('상품공시실', 'https://m.hanainsure.co.kr/w/disclosure/product/saleProduct'),
      L('공식', 'https://www.hanainsure.co.kr/'),
    ],
    phones: tel('1566-3000', '02-6299-6821', '02-6670-8110'),
    fax: [N('청구', '0505-170-0765'), N('청구(대체)', '0504-3764-0765'), N('청구(대체)', '0505-152-0698')],
  },
  {
    id: 'aig-general',
    category: 'nonlife',
    name: 'AIG손해보험',
    design: [L('설계전산', 'https://sso.aig.co.kr/'), L('GA시스템', 'https://ga.aig.co.kr/')],
    policy: [L('상품공시실', 'https://m.aig.co.kr/wo/dpwot001.html?menuId=MS702'), L('공식', 'https://aig.co.kr/')],
    phones: tel('1544-2792', '1544-2792', '02-2260-6855'),
    fax: [N('청구', '02-2011-4607')],
  },
  {
    id: 'lina-general',
    category: 'nonlife',
    name: '라이나손해보험 (처브/에이스)',
    design: [L('설계전산', 'https://ga.linagi.com'), L('에이스전산', 'http://itm.aceinsurance.co.kr/')],
    policy: [L('처브/라이나 상품공시실', 'https://www.chubb.com/kr-kr/disclosure/product-disclosure.html')],
    phones: tel('1566-5800', '1833-9513', '02-6922-5100'),
    fax: [N('청구', '02-2127-2300'), N('청구(대체)', '02-2127-2308'), N('치아', '02-6913-8482')],
  },
  {
    id: 'yebyeol-general',
    category: 'nonlife',
    name: '예별손해보험 (구 MG손보)',
    design: [L('설계전산', 'https://mganet.mggeneralins.com/'), L('예별GA', 'https://ybanet.yebyeol.co.kr')],
    policy: [L('공식/공시실', 'https://www.mggeneralins.com/')],
    phones: tel('1588-5959', '1577-3777', '02-3788-2261'),
    fax: [N('청구', '0505-088-1646')],
  },

  // ── 생명보험사 21
  {
    id: 'samsung-life',
    category: 'life',
    name: '삼성생명',
    design: [L('설계전산', 'https://ga.samsunglife.com/'), L('ConnectPlus', 'https://connectplus.samsunglife.com')],
    policy: [
      L('상품공시실', 'https://www.samsunglife.com/individual/products/disclosure/sales/PDO-PRPRI010110M'),
      L('공식', 'https://www.samsunglife.com'),
    ],
    phones: tel('1588-3114', '1588-3115', '02-311-4500'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'hanwha-life',
    category: 'life',
    name: '한화생명',
    design: [L('설계전산', 'https://hmp.hanwhalife.com/online/ga')],
    policy: [
      L('상품공시실', 'https://www.hanwhalife.com/main/disclosure/goods/disclosurenotice/DF_GDDN000_P10000.do'),
      L('공식', 'https://www.hanwhalife.com/'),
    ],
    phones: tel('1588-6363', '1800-6633', '02-1522-6379'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'kyobo-life',
    category: 'life',
    name: '교보생명',
    design: [L('설계전산', 'https://ga.kyobo.com'), L('kyoboga.com', 'https://www.kyoboga.com/')],
    policy: [
      L('상품공시실', 'https://www.kyobo.com/dgt/web/product-official/all-product/search'),
      L('공식', 'https://www.kyobo.com/'),
    ],
    phones: tel('1588-1001', '1588-1636', '02-721-3130'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'shinhan-life',
    category: 'life',
    name: '신한라이프',
    design: [L('설계전산', 'https://ga.shinhanlife.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.shinhanlife.co.kr/')],
    phones: tel('1588-5580', '1522-2285', '02-3455-4119'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'nh-life',
    category: 'life',
    name: 'NH농협생명',
    design: [L('설계전산', 'https://sfa.nhlife.co.kr:8443/')],
    policy: [L('공식/상품공시실', 'https://www.nhlife.co.kr/')],
    phones: tel('1544-4000', '1544-4422', '02-3786-8800'),
    fax: [N('청구', '02-6971-6040')],
  },
  {
    id: 'tongyang-life',
    category: 'life',
    name: '동양생명',
    design: [L('설계전산', 'https://1004.myangel.co.kr/')],
    policy: [L('상품공시실', 'https://pbano.myangel.co.kr/'), L('공식', 'https://www.myangel.co.kr/')],
    phones: tel('1577-1004', '080-899-1004', '02-728-9900'),
    fax: [N('청구', '02-3289-4517'), N('청구(대체)', '02-3289-4516')],
  },
  {
    id: 'mirae-life',
    category: 'life',
    name: '미래에셋생명',
    design: [L('설계전산', 'https://www.loveageplan.com/')],
    policy: [L('공식/상품공시실', 'https://life.miraeasset.com/')],
    phones: tel('1588-0220', '1588-0220', '02-3271-5108'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'kb-life',
    category: 'life',
    name: 'KB라이프생명',
    design: [L('설계전산', 'https://sfa.kblife.co.kr/'), L('구 푸르덴셜', 'https://ga2.prudential.co.kr')],
    policy: [L('공식/상품공시실', 'https://www.kblife.co.kr/')],
    phones: tel('1588-3374', '1566-2730', '1899-3899'),
    fax: [N('청구', '02-6220-9912'), N('청구(대체)', '02-390-4629')],
    faxNote: '가상번호 부여도 가능',
  },
  {
    id: 'db-life',
    category: 'life',
    name: 'DB생명',
    design: [L('설계전산', 'https://etopia.idblife.com/')],
    policy: [L('공식/상품공시실', 'https://www.idblife.com/')],
    phones: tel('1588-3131', '02-6470-7663', '02-2119-5151'),
    fax: [N('청구', '0505-129-3134')],
  },
  {
    id: 'heungkuk-life',
    category: 'life',
    name: '흥국생명',
    design: [L('설계전산', 'https://e-life.heungkuklife.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.heungkuklife.co.kr/')],
    phones: tel('1588-2288', '1877-7006', '031-786-8088'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'lina-life',
    category: 'life',
    name: '라이나생명',
    design: [L('설계전산', 'https://ga.lina.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.lina.co.kr/')],
    phones: tel('1588-0058', '1588-2442', '02-3781-2006'),
    fax: [N('청구', '02-6944-1200')],
  },
  {
    id: 'metlife',
    category: 'life',
    name: '메트라이프생명',
    design: [L('설계전산', 'https://metplus.metlife.co.kr/')],
    policy: [
      L('상품공시실', 'https://brand.metlife.co.kr/pn/paReal/insuProductDisclMain.do'),
      L('공식', 'https://www.metlife.co.kr/'),
    ],
    phones: tel('1588-9600', '1588-9609', '1899-0751'),
    fax: [N('청구', '02-3469-9428')],
    faxNote: '가상번호 부여도 가능',
  },
  {
    id: 'aia-life',
    category: 'life',
    name: 'AIA생명',
    design: [L('설계전산', 'https://imap.aia.co.kr/')],
    policy: [
      L('상품공시실', 'https://www.aia.co.kr/ko/disclosure/our-products/disclosing-process.html'),
      L('공식', 'https://www.aia.co.kr/'),
    ],
    phones: tel('1588-9898', '1588-2513', '1588-2937'),
    fax: [N('청구', '02-2021-4540')],
  },
  {
    id: 'kdb-life',
    category: 'life',
    name: 'KDB생명',
    design: [L('설계전산', 'http://kss.kdblife.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.kdblife.co.kr/')],
    phones: tel('1588-4040', '1588-4040', '02-6303-2771'),
    fax: [N('청구', '02-2669-7939'), N('청구(대체)', '02-2669-7930'), N('청구(대체)', '02-2669-6500')],
  },
  {
    id: 'im-life',
    category: 'life',
    name: 'iM라이프 (구 DGB생명)',
    design: [L('설계전산', 'https://fgs.imlifeins.co.kr'), L('구 주소', 'https://fgs.dgbfnlife.com:8443/')],
    policy: [L('공식/상품공시실', 'https://www.dgbfnlife.com/')],
    phones: tel('1588-4770', '1588-4770', '02-2087-9594'),
    fax: [N('청구', '0505-083-5420')],
  },
  {
    id: 'abl-life',
    category: 'life',
    name: 'ABL생명',
    design: [L('설계전산', 'https://ga.abllife.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.abllife.co.kr/')],
    phones: tel('1588-6500', '1566-1002', '02-3787-8583'),
    fax: [N('청구', '02-3299-5544')],
    faxNote: '가상번호 부여도 가능',
  },
  {
    id: 'hana-life',
    category: 'life',
    name: '하나생명',
    design: [L('설계전산', 'https://ga.hanalife.co.kr')],
    policy: [KLIA_DISCLOSURE],
    phones: tel('1577-1112', '1577-1112', '02-3709-8602~3'),
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'ibk-pension',
    category: 'life',
    name: 'IBK연금보험',
    design: [L('설계전산', 'https://vpn.ibkinsu.co.kr/'), L('sf.ibki.co.kr', 'https://sf.ibki.co.kr')],
    policy: [L('공식/상품공시실', 'https://www.ibki.co.kr/')],
    phones: tel('1577-4117', '02-2270-1661', '02-2270-1692'),
    fax: [N('청구', '02-2270-1577')],
  },
  {
    id: 'fubon-hyundai-life',
    category: 'life',
    name: '푸본현대생명',
    design: [L('설계전산', 'https://wsfa.hyundailife.com/')],
    policy: [L('공식/상품공시실', 'https://www.fubonhyundai.com/')],
    phones: tel('1577-3311', undefined, '080-860-1212'),
    fax: [N('청구', '0505-106-0311')],
  },
  {
    id: 'chubb-life',
    category: 'life',
    name: '처브라이프생명',
    design: [L('설계전산', 'https://esmart.chubblife.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.chubblife.co.kr/')],
    phones: tel('1599-4600', '1599-4600', '1599-4646'),
    fax: [N('청구', '02-3480-7801')],
  },
  {
    id: 'cardif-life',
    category: 'life',
    name: 'BNP파리바 카디프생명',
    design: [L('설계전산', 'https://ga.cardif.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.cardif.co.kr/')],
    phones: tel('1688-1118', '1688-1118', '1577-3435'),
    fax: [],
    faxNote: VIRTUAL,
  },

  // ── 공제조합·디지털 9
  {
    id: 'epost-life',
    category: 'mutual_digital',
    name: '우체국보험',
    design: [L('공식 포털', 'https://epostlife.go.kr/')],
    policy: [L('상품공시실', 'https://epostlife.go.kr/ASISDM00AT.do')],
    phones: [N('대표', '1599-0100'), N('전산', '1599-0100')],
    fax: [
      N('서울', '0505-005-1224'),
      N('경인동부', '0505-005-1427'),
      N('경인서부', '0505-005-1428'),
      N('강원', '0505-005-2271'),
      N('충청', '0505-005-1788'),
      N('전북', '0505-005-2163'),
      N('전남', '0505-005-1921'),
      N('부산', '0505-005-1623'),
      N('경북', '0505-005-2070'),
      N('제주', '0505-005-2296'),
    ],
    faxNote: '지역별 팩스',
  },
  {
    id: 'mg-kfcc',
    category: 'mutual_digital',
    name: 'MG새마을금고 공제',
    design: [L('공식 포털', 'https://kfcc.in.or.kr/')],
    policy: [L('공제 안내', 'https://kfcc.in.or.kr/')],
    phones: [N('대표', '1599-9010'), N('대표(대체)', '1599-9019')],
    fax: [N('청구', '02-3016-7674')],
  },
  {
    id: 'suhyup',
    category: 'mutual_digital',
    name: '수협공제 (수협보험)',
    design: [L('공식 포털', 'https://ins.suhyup.co.kr/MWACPI0310.do')],
    policy: [L('공제약관 공시실', 'https://ins.suhyup.co.kr/MWACPI0310.do')],
    phones: [N('대표', '1588-4119')],
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'cu-mutual',
    category: 'mutual_digital',
    name: '신협공제',
    design: [L('공식 포털', 'http://www.cu.co.kr/product/cm/cntnts/cntntsView.do?mi=100183&cntntsId=1235')],
    policy: [L('공제 안내', 'http://www.cu.co.kr/product/cm/cntnts/cntntsView.do?mi=100183&cntntsId=1235')],
    phones: [N('대표', '1544-3030')],
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'axa-general',
    category: 'mutual_digital',
    name: 'AXA손해보험',
    design: [L('공식', 'https://www.axa.co.kr/')],
    policy: [L('공식/상품공시실', 'https://www.axa.co.kr/')],
    phones: [N('대표', '1566-1566')],
    fax: [],
    faxNote: VIRTUAL,
  },
  {
    id: 'carrot',
    category: 'mutual_digital',
    name: '캐롯손해보험',
    design: [L('공식', 'https://www.carrotins.com/')],
    policy: [L('공식/공시실', 'https://www.carrotins.com/')],
    phones: [N('대표', '1566-0300'), N('한화손보', '1566-8000')],
    fax: [],
    faxNote: '모바일 앱 / QR 간편접수',
  },
  {
    id: 'kakaopay-ins',
    category: 'mutual_digital',
    name: '카카오페이손해보험',
    design: [L('공식', 'https://kakaopayinscorp.co.kr/')],
    policy: [L('상품공시실', 'https://kakaopayinscorp.co.kr/disclosure/goods')],
    phones: [N('대표', '1544-0022')],
    fax: [],
    faxNote: '카카오톡 채널 / 앱 간편청구',
  },
  {
    id: 'shinhan-ez',
    category: 'mutual_digital',
    name: '신한EZ손해보험',
    design: [L('공식', 'https://www.shinhanez.co.kr/')],
    policy: [L('상품공시실', 'https://www.shinhanez.co.kr/static/pub/PUB2000T021.html')],
    phones: [N('대표', '1544-2580')],
    fax: [],
    faxNote: '콜센터 / 모바일 앱 접수',
  },
  {
    id: 'lifeplanet',
    category: 'mutual_digital',
    name: '교보라이프플래닛생명',
    design: [L('공식', 'https://m.lifeplanet.co.kr:444/startmain/main.dev')],
    policy: [L('공식/공시실', 'https://m.lifeplanet.co.kr:444/startmain/main.dev')],
    phones: [N('대표', '1566-0999')],
    fax: [],
    faxNote: '웹 / 모바일 앱 접수',
  },
];
