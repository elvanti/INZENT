// 공공데이터포털(data.go.kr) 검색: 심평원 질병정보서비스(질병명칭/코드조회)·식약처 의약품개요정보(e약은요)·
// 심평원 병원정보서비스(hospInfoServicev2/getHospBasisList)·약국정보서비스(pharmacyInfoService/getParmacyBasisList, 'Parmacy'는 업체 철자).
// 병원·약국 명세는 사용자가 준 심평원 OpenAPI 활용가이드(병원 210616, 약국 v1.2 2026-09-10)를 따랐다. XML 만, 좌표 태그는 XPos·YPos.
// 병원은 가이드의 옛 주소(hospInfoService1/getHospBasisList1)로 부르면 운영에서 실패해(약국은 성공, 2026-12-11)
// 포털의 현재 버전 주소로 바꿨다. 요청·응답 항목은 같다.
// 명세(2026-12-07 data.go.kr 15119055·15075057 확인): 질병은 XML 만, 필수 sickType·medTp·diseaseType·searchText.
// 약은 type=json, 인증키 이름이 ServiceKey(대문자 S). 상세 기능 경로(getDissNameCodeList1·getDrbEasyDrugList)는 명세 화면에
// 이름이 없어 포털 관례로 정했고, 2026-12-07 실제 키로 응답을 확인했다.
// 검색어는 질병명·약 이름뿐이라 개인정보가 아니다. 인증키는 로그·오류 문구에 싣지 않는다.

export interface DiseaseHit {
  code: string;
  name: string;
}
export interface DrugHit {
  itemSeq: string;
  name: string;
  company: string;
  efficacy: string;
  usage: string;
  warning: string;
  caution: string;
  interaction: string;
  sideEffect: string;
  storage: string;
}
export interface SearchPage<T> {
  items: T[];
  total: number;
}

/** 병원·약국 한 곳(심평원 기본목록). 요양기호(ykiho)는 업체가 암호화한 값이라 목록 열쇠로만 쓴다 */
export interface FacilityHit {
  id: string;
  name: string;
  kind: string;
  address: string;
  phone: string;
  homepage: string;
  postNo: string;
  openedOn: string;
  doctors: number | null;
  /** 좌표로 찾았을 때 그 점에서 떨어진 거리(m). 업체 응답 예시(약국 v1.2)로 단위가 미터임을 확인했다 */
  distance: number | null;
}
/**
 * 병원·약국 검색 조건. 지역은 시도 코드(심평원 6자리)·읍면동 이름, 병원만 종별·진료과목.
 * near 는 설계사 브라우저가 준 위치(위도·경도·반경 m). 업체로만 넘기고 저장·로그하지 않는다.
 */
export interface FacilityQuery {
  name?: string;
  sido?: string;
  emdong?: string;
  kind?: string;
  dept?: string;
  near?: { lat: number; lng: number; radius: number };
  page: number;
}

export interface PublicDataClient {
  searchDiseases(query: string, page: number): Promise<SearchPage<DiseaseHit>>;
  searchDrugs(query: string, page: number): Promise<SearchPage<DrugHit>>;
  searchHospitals(query: FacilityQuery): Promise<SearchPage<FacilityHit>>;
  searchPharmacies(query: FacilityQuery): Promise<SearchPage<FacilityHit>>;
}

/** 업체 응답 실패(키 오류·한도 초과·형식 이상). 원인 문구는 업체 결과 코드만 */
export class PublicDataError extends Error {
  constructor(readonly reason: string) {
    super(`public data error: ${reason}`);
  }
}

const DISEASE_URL = 'https://apis.data.go.kr/B551182/diseaseInfoService1/getDissNameCodeList1';
const DRUG_URL = 'https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList';
const HOSPITAL_URL = 'https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList';
const PHARMACY_URL = 'https://apis.data.go.kr/B551182/pharmacyInfoService/getParmacyBasisList';
export const PAGE_SIZE = 20;

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => XML_ENTITIES[e]!)
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .trim();
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unxml(m[1]!) : '';
};

/** 질병 응답(XML) → 결과. resultCode 가 00 이 아니면 오류 */
export function parseDiseaseXml(xml: string): SearchPage<DiseaseHit> {
  const code = tag(xml, 'resultCode');
  if (code && code !== '00') throw new PublicDataError(`disease_${code}`);
  if (!/<response[\s>]/.test(xml)) throw new PublicDataError('disease_format');
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((m) => ({ code: tag(m[1]!, 'sickCd'), name: tag(m[1]!, 'sickNm') }))
    .filter((i) => i.code && i.name);
  return { items, total: Number(tag(xml, 'totalCount')) || items.length };
}

/** 병원·약국 응답(XML) → 결과. what 은 오류 원인 코드 앞머리(hospital·pharmacy) */
export function parseFacilityXml(xml: string, what: string): SearchPage<FacilityHit> {
  // 키 오류 등 게이트웨이 오류는 OpenAPI_ServiceResponse 의 returnReasonCode 로 온다
  const code = tag(xml, 'resultCode') || tag(xml, 'returnReasonCode');
  if (code && code !== '00') throw new PublicDataError(`${what}_${code}`);
  if (!/<response[\s>]/.test(xml)) throw new PublicDataError(`${what}_format`);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((m) => {
      const it = m[1]!;
      const doctors = tag(it, 'drTotCnt');
      const distance = tag(it, 'distance');
      return {
        id: tag(it, 'ykiho'),
        name: tag(it, 'yadmNm'),
        kind: tag(it, 'clCdNm'),
        address: tag(it, 'addr'),
        phone: tag(it, 'telno'),
        homepage: tag(it, 'hospUrl'),
        postNo: tag(it, 'postNo'),
        openedOn: tag(it, 'estbDd'),
        doctors: doctors && Number.isFinite(Number(doctors)) ? Number(doctors) : null,
        distance: distance && Number.isFinite(Number(distance)) ? Math.round(Number(distance)) : null,
      };
    })
    .filter((f) => f.id && f.name);
  return { items, total: Number(tag(xml, 'totalCount')) || items.length };
}

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/<[^>]+>/g, '').trim() : '');

/** 약 응답(JSON) → 결과. body.items 가 배열이거나 { item: [...] } 인 두 꼴을 모두 받는다 */
export function parseDrugJson(json: unknown): SearchPage<DrugHit> {
  const root = (json ?? {}) as Raw;
  const header = (root.header ?? (root.response as Raw | undefined)?.header) as Raw | undefined;
  const code = header?.resultCode;
  if (code !== undefined && code !== '00') throw new PublicDataError(`drug_${String(code)}`);
  const body = (root.body ?? (root.response as Raw | undefined)?.body) as Raw | undefined;
  if (!body) throw new PublicDataError('drug_format');
  const rawItems = body.items;
  const list: Raw[] = Array.isArray(rawItems)
    ? (rawItems as Raw[])
    : rawItems && typeof rawItems === 'object'
      ? ([] as Raw[]).concat(((rawItems as Raw).item as Raw | Raw[] | undefined) ?? [])
      : [];
  const items = list
    .map((r) => ({
      itemSeq: text(String(r.itemSeq ?? '')),
      name: text(r.itemName),
      company: text(r.entpName),
      efficacy: text(r.efcyQesitm),
      usage: text(r.useMethodQesitm),
      warning: text(r.atpnWarnQesitm),
      caution: text(r.atpnQesitm),
      interaction: text(r.intrcQesitm),
      sideEffect: text(r.seQesitm),
      storage: text(r.depositMethodQesitm),
    }))
    .filter((d) => d.itemSeq && d.name);
  return { items, total: Number(body.totalCount) || items.length };
}

/** 'I10', 'i10.9', 'K35' 처럼 코드 모양이면 코드 검색, 아니면 이름 검색 */
/**
 * 연결 실패를 원인별 짧은 이름으로: 시간 초과는 timeout, 그 밖은 network_<시스템 오류 코드>(예 network_ECONNRESET).
 * 운영 로그를 못 볼 때 화면의 원인 코드로 구분하려는 것. 오류 메시지(주소·인증키가 들 수 있다)는 쓰지 않는다.
 */
export function networkReason(e: unknown): string {
  const err = e as { name?: unknown; cause?: { code?: unknown } } | null;
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'timeout';
  const code = err?.cause?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,30}$/.test(code) ? `network_${code}` : 'network';
}

export const looksLikeKcd = (q: string) => /^[A-Za-z]\d{2}(\.?\d{0,2})?$/.test(q.trim());

export class DataGoKrClient implements PublicDataClient {
  constructor(
    private readonly serviceKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
    // 질병명 검색은 처음 묻는 말이면 20초를 넘기도 한다(실측 23초). nginx proxy_read_timeout(60초)보다는 짧게
    private readonly timeoutMs = 30_000,
  ) {}

  private async get(url: string, params: Record<string, string>): Promise<Response> {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    let res: Response;
    try {
      res = await this.fetchImpl(u, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      throw new PublicDataError(networkReason(e));
    }
    if (!res.ok) throw new PublicDataError(`http_${res.status}`);
    return res;
  }

  /** 본문 읽기 중 끊김·시간 초과도 업체 오류로(그대로 두면 500 이 된다) */
  private async text(res: Response): Promise<string> {
    try {
      return await res.text();
    } catch (e) {
      throw new PublicDataError(networkReason(e));
    }
  }

  async searchDiseases(query: string, page: number): Promise<SearchPage<DiseaseHit>> {
    const byCode = looksLikeKcd(query);
    const q = byCode ? query.trim().toUpperCase().replace('.', '') : query.trim();
    const res = await this.get(DISEASE_URL, {
      serviceKey: this.serviceKey,
      pageNo: String(page),
      numOfRows: String(PAGE_SIZE),
      // 3자리 코드는 3단 상병(대표 병명), 그 밖은 4단 상병(세부 병명)
      sickType: byCode && q.length === 3 ? '1' : '2',
      medTp: '1',
      diseaseType: byCode ? 'SICK_CD' : 'SICK_NM',
      searchText: q,
    });
    return parseDiseaseXml(await this.text(res));
  }

  async searchDrugs(query: string, page: number): Promise<SearchPage<DrugHit>> {
    const res = await this.get(DRUG_URL, {
      ServiceKey: this.serviceKey,
      pageNo: String(page),
      numOfRows: String(PAGE_SIZE),
      itemName: query.trim(),
      type: 'json',
    });
    const body = await this.text(res);
    // 키 오류 등은 json 을 달라고 해도 XML 오류 본문으로 온다
    if (body.trimStart().startsWith('<')) {
      const code = tag(body, 'returnReasonCode') || tag(body, 'resultCode') || 'format';
      throw new PublicDataError(`drug_${code}`);
    }
    try {
      return parseDrugJson(JSON.parse(body));
    } catch (e) {
      if (e instanceof PublicDataError) throw e;
      throw new PublicDataError('drug_format');
    }
  }

  private async facilities(url: string, what: string, q: FacilityQuery): Promise<SearchPage<FacilityHit>> {
    const params: Record<string, string> = {
      serviceKey: this.serviceKey,
      pageNo: String(q.page),
      numOfRows: String(PAGE_SIZE),
    };
    if (q.name) params.yadmNm = q.name.trim();
    if (q.sido) params.sidoCd = q.sido;
    if (q.emdong) params.emdongNm = q.emdong.trim();
    if (q.kind) params.clCd = q.kind;
    if (q.dept) params.dgsbjtCd = q.dept;
    // 업체 좌표: xPos = 경도, yPos = 위도
    if (q.near) {
      params.xPos = q.near.lng.toFixed(6);
      params.yPos = q.near.lat.toFixed(6);
      params.radius = String(q.near.radius);
    }
    return parseFacilityXml(await this.text(await this.get(url, params)), what);
  }

  searchHospitals(q: FacilityQuery): Promise<SearchPage<FacilityHit>> {
    return this.facilities(HOSPITAL_URL, 'hospital', q);
  }

  searchPharmacies(q: FacilityQuery): Promise<SearchPage<FacilityHit>> {
    // 약국 목록은 종별·진료과목을 받지 않는다
    return this.facilities(PHARMACY_URL, 'pharmacy', { ...q, kind: undefined, dept: undefined });
  }
}
