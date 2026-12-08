import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  HIRA_DOC_LABEL,
  deriveFromRrn,
  evaluateDisclosure,
  mergeHiraDocuments,
  parseHiraDocument,
  type BasicVisit,
  type DisclosureReport,
  type Finding,
  type ParsedHiraDocument,
  type QuestionResult,
  type Verdict,
} from '@inzent/shared';
import { generatedApi } from '../../platform/api/generated';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useGetCustomerQuery } from '../customers';
import { useStepUp } from '../security';
import { loadLinkHira, type LinkHira } from '../unclaimed';
import { PdfOpenError, readHiraPdf } from './pdf';
import {
  Button,
  DatePicker,
  Field,
  InlineNotice,
  PageHeader,
  Panel,
  StatusBadge,
  TextField,
  ToggleBadgeGroup,
  type StatusTone,
} from '@inzent/ui';
import control from '@inzent/ui/styles/control.module.css';
import page from '@inzent/ui/styles/page.module.css';
import styles from './components/disclosure.module.css';

const VERDICT: Record<Verdict, { label: string; tone: StatusTone }> = {
  disclose: { label: '고지', tone: 'danger' },
  check: { label: '확인', tone: 'warning' },
  skip: { label: '해당없음', tone: 'neutral' },
};
const ANSWER_TONE: Record<QuestionResult['answer'], StatusTone> = {
  예: 'danger',
  '확인 필요': 'warning',
  아니오: 'success',
};

type Row = {
  date: string | null;
  provider: string;
  visitType: '외래' | '입원';
  kcd: string;
  name: string;
  days: string;
};
const emptyRow = (): Row => ({ date: null, provider: '', visitType: '외래', kcd: '', name: '', days: '1' });

/** 직접 입력한 진료 한 줄을 엔진의 기본진료정보 한 건으로 바꾼다. KCD는 'I10.9' 형식(점 포함·생략 모두 가능). */
function toVisit(r: Row, seq: number): BasicVisit {
  const kcd = r.kcd.trim().toUpperCase();
  const dotted = kcd.length > 3 && !kcd.includes('.') ? `${kcd.slice(0, 3)}.${kcd.slice(3)}` : kcd;
  return {
    seq,
    date: r.date ?? '',
    provider: r.provider.trim() || '(기관 미입력)',
    department: '',
    visitType: r.visitType,
    rawCode: `A${dotted.replace('.', '')}`,
    kcd: dotted || null,
    diseaseName: r.name.trim(),
    medicine: '양방',
    days: Math.max(1, Number(r.days) || 1),
    totalCost: null,
  };
}

type PdfStatus = 'reading' | 'ok' | 'need-password' | 'wrong-password' | 'error';
type PdfFile = {
  id: number;
  name: string;
  bytes: Uint8Array;
  status: PdfStatus;
  doc?: ParsedHiraDocument;
  error?: string;
};
const PDF_STATUS: Record<PdfStatus, { label: string; tone: StatusTone }> = {
  reading: { label: '읽는 중', tone: 'neutral' },
  ok: { label: '읽음', tone: 'success' },
  'need-password': { label: '고객 선택 필요', tone: 'warning' },
  'wrong-password': { label: '생년월일 불일치', tone: 'danger' },
  error: { label: '읽기 실패', tone: 'danger' },
};

// 고객 고르기: 고객 feature 엔드포인트를 생성 훅으로 직접 쓴다(claims 와 같은 방식)
const { useListCustomersQuery } = generatedApi;
/**
 * 심평원 PDF 비밀번호 = 생년월일 8자리(YYYYMMDD). 실제 잠긴 파일 4개로 확인(2026-11-29, 앞 6자리로는 안 열림).
 * rrnMasked 는 '920408-1******' — 뒤 첫 숫자로 1900·2000년대를 가려 8자리를 만든다.
 */
const birth8Of = (rrnMasked: string): string =>
  (/^\d{6}/.test(rrnMasked)
    ? deriveFromRrn(rrnMasked.slice(0, 6), rrnMasked.charAt(7))?.birthDate.replaceAll('-', '')
    : undefined) ?? '';

/** 고객 링크 조회(미청구 보험금 찾기에서 고객이 보낸 심평원 자료) 불러오기 상태 */
type LinkState = null | { kind: 'loading' } | { kind: 'error'; message: string } | LinkHira;
const LINK_NOTE: Partial<Record<NonNullable<LinkState>['kind'], string>> = {
  loading: '고객 링크 조회 결과를 이 기기에서 여는 중입니다.',
  none: '이 고객이 링크로 제출한 조회 결과가 없습니다. 미청구 보험금 찾기에서 조회 링크를 보내거나 PDF를 올려 주세요.',
  old: '이 고객의 조회 결과는 예전 형식(3년, 처방 없음)이라 고지의무에 쓸 수 없습니다. 링크로 다시 조회하거나 PDF를 올려 주세요.',
};

const NEED_CUSTOMER = '잠긴 PDF입니다. 위에서 고객을 고르면 그 고객의 생년월일 8자리로 자동으로 엽니다.';
const NOT_THIS_CUSTOMER = '고른 고객의 생년월일로 열리지 않습니다. 이 고객의 PDF가 맞는지 확인해 주세요.';

/** 고른 고객의 생년월일 8자리(없으면 비밀번호 없이)로 연다. 비밀번호를 사람이 넣는 길은 두지 않는다(2026-11-29 사용자 지시). */
async function openPdf(f: PdfFile, birth8: string): Promise<Partial<PdfFile>> {
  try {
    return { status: 'ok', doc: parseHiraDocument(await readHiraPdf(f.bytes, birth8), f.name), error: undefined };
  } catch (e) {
    if (!(e instanceof PdfOpenError))
      return { status: 'error', doc: undefined, error: e instanceof Error ? e.message : '읽지 못했습니다.' };
    if (e.code === 'NOT_PDF') return { status: 'error', doc: undefined, error: e.message };
    return birth8
      ? { status: 'wrong-password', doc: undefined, error: NOT_THIS_CUSTOMER }
      : { status: 'need-password', doc: undefined, error: NEED_CUSTOMER };
  }
}

function FindingItem({ f }: { f: Finding }) {
  const v = VERDICT[f.verdict];
  return (
    <li className={styles.finding}>
      <div className={styles.inline}>
        <StatusBadge tone={v.tone}>{v.label}</StatusBadge>
        <span className={styles.findingName}>
          {f.kcd} {f.diseaseName}
        </span>
      </div>
      <ul className={styles.reasons}>
        {f.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </li>
  );
}

function Question({ q }: { q: QuestionResult }) {
  return (
    <section className={styles.question} aria-label={`${q.id} ${q.label}`}>
      <div className={styles.inline}>
        <h4 className={styles.questionTitle}>
          {q.id}. {q.label}
        </h4>
        <StatusBadge tone={ANSWER_TONE[q.answer]}>{q.answer}</StatusBadge>
        <span className={styles.caption}>
          {q.from} ~ {q.to}
        </span>
      </div>
      {q.findings.length > 0 ? (
        <ul className={styles.findings}>
          {q.findings.map((f) => (
            <FindingItem key={`${f.groupKey}-${f.verdict}`} f={f} />
          ))}
        </ul>
      ) : null}
      {q.notes.map((n) => (
        <p key={n} className={styles.caption}>
          {n}
        </p>
      ))}
    </section>
  );
}

/**
 * 고지의무 판정 화면(UX-33). 심평원 '내 진료정보 열람' PDF를 올리거나 진료 내역을 직접 입력해 엔진(hira-disclosure)으로 판정한다.
 * PDF가 있으면 PDF 기록으로, 없으면 직접 입력으로 판정한다. 파일·입력은 이 브라우저 메모리에서만 다루고 저장·전송하지 않는다.
 */
export function DisclosurePage() {
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [pdfs, setPdfs] = useState<PdfFile[]>([]);
  const [customerQ, setCustomerQ] = useState('');
  const [customer, setCustomer] = useState<{ id: string; name: string; birth8: string } | null>(null);
  const [link, setLink] = useState<LinkState>(null);
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const found = useListCustomersQuery(
    { q: customerQ, sort: 'name', limit: 5, offset: 0 },
    { skip: customerQ.trim().length === 0 },
  );
  const [manualReport, setReport] = useState<DisclosureReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const valid = useMemo(() => rows.filter((r) => r.date), [rows]);
  const docs = useMemo(() => pdfs.flatMap((f) => (f.status === 'ok' && f.doc ? [f.doc] : [])), [pdfs]);
  // PDF가 열리면 판정 버튼 없이 바로 결과를 낸다. 기준일을 비우면 엔진이 PDF 출력일을 쓴다
  const pdfResult = useMemo(() => {
    if (!docs.length) return null;
    try {
      return { report: evaluateDisclosure(mergeHiraDocuments(docs), { referenceDate: referenceDate ?? undefined }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '판정에 실패했습니다.' };
    }
  }, [docs, referenceDate]);
  // 링크 조회 결과: 기준일을 비우면 조회한 날(출력일이 없다). PDF 를 올리면 PDF 가 우선
  const linkResult = useMemo(() => {
    if (link?.kind !== 'ok') return null;
    try {
      return { report: evaluateDisclosure(link.history, { referenceDate: referenceDate ?? link.range.to }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '판정에 실패했습니다.' };
    }
  }, [link, referenceDate]);
  const source = docs.length ? 'pdf' : linkResult ? 'link' : 'manual';
  const auto = source === 'pdf' ? pdfResult : source === 'link' ? linkResult : null;
  const report = auto ? (auto.report ?? null) : manualReport;
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const patchPdf = (id: number, p: Partial<PdfFile>) =>
    setPdfs((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));
  // 고객을 고르거나 지울 때마다 올린다. 열기가 끝났을 때 그 사이 고객이 바뀌었으면 결과를 버린다(다른 고객 결과가 섞이지 않게)
  const customerGen = useRef(0);
  /** 지금 고른 고객의 생년월일 — 파일을 읽는(await) 사이 고객이 바뀌어도 최신 값으로 연다 */
  const birthNow = useRef('');
  // gen 은 작업을 시작할 때 한 번 잡는다 — 중간에 고객이 바뀌면 남은 파일을 이전 생년월일로 열지 않고 멈춘다
  const openAll = async (files: PdfFile[], birth8: string, gen: number) => {
    for (const f of files) {
      if (gen !== customerGen.current) return;
      const r = await openPdf(f, birth8);
      if (gen !== customerGen.current) return;
      patchPdf(f.id, r);
    }
  };

  const addPdfs = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    const added = await Promise.all(
      picked.map(async (f, i) => ({
        id: Date.now() + i,
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
        status: 'reading' as const,
      })),
    );
    // 바이트를 다 읽은 뒤의 고객으로 연다(읽는 사이 고객을 바꿨으면 바뀐 고객으로, 지웠으면 잠근 채)
    const gen = customerGen.current;
    setReport(null);
    setPdfs((fs) => [...fs, ...added]);
    await openAll(added, birthNow.current, gen);
  };
  const pickCustomer = async (c: { id: string; name: string; rrnMasked: string }) => {
    const birth8 = birth8Of(c.rrnMasked);
    setCustomer({ id: c.id, name: c.name, birth8 });
    setLink(null);
    birthNow.current = birth8;
    setCustomerQ('');
    // 고객이 바뀌면 이미 올린 파일도 전부 새 고객의 생년월일로 다시 연다 — 다른 사람의 PDF가 이 고객 결과에 섞이지 않게
    const gen = ++customerGen.current;
    // 다시 열기 전에 열어 둔 파일을 모두 닫는다(첫 파일을 여는 동안 나머지 파일의 이전 고객 기록이 판정에 남지 않게)
    setPdfs((fs) => fs.map((f) => ({ ...f, status: 'reading', doc: undefined, error: undefined })));
    await openAll(pdfs, birth8, gen);
  };
  const clearCustomer = (q: string) => {
    setCustomerQ(q);
    if (!customer) return;
    setCustomer(null);
    setLink(null);
    birthNow.current = '';
    customerGen.current += 1;
    // 고객을 지우면 열어 둔 파일도 잠근다(누구의 결과인지 모르는 채 판정이 남지 않게)
    setPdfs((fs) => fs.map((f) => ({ ...f, status: 'need-password', doc: undefined, error: NEED_CUSTOMER })));
  };

  /** 고객 링크 조회 결과로 보기. 늦게 끝난 응답이 다른 고객 화면에 붙지 않게 세대를 본다 */
  const openLink = async (customerId: string) => {
    const gen = customerGen.current;
    setLink({ kind: 'loading' });
    try {
      // 제출본 키는 최근 2단계 인증을 요구한다(mfa_required) → 본인 확인 뒤 한 번만 다시 연다
      const r = await dispatch(loadLinkHira(customerId)).catch(async (e: unknown) => {
        if (errorOf(e).code !== 'mfa_required' || !(await ensureStepUp({ force: true }))) throw e;
        return dispatch(loadLinkHira(customerId));
      });
      if (gen === customerGen.current) setLink(r);
    } catch (e) {
      if (gen === customerGen.current) setLink({ kind: 'error', message: errorOf(e).message });
    }
  };

  // 미청구 화면의 [고지의무 보기](?customer=<id>)로 왔으면 그 고객을 고르고 링크 결과를 바로 연다(한 번만)
  const [params] = useSearchParams();
  const fromLink = params.get('customer');
  const preset = useGetCustomerQuery({ id: fromLink ?? '' }, { skip: !fromLink });
  const presetDone = useRef(false);
  useEffect(() => {
    const c = preset.data;
    if (!c || presetDone.current) return;
    presetDone.current = true;
    void pickCustomer(c).then(() => openLink(c.id));
  }, [preset.data]); // 처음 한 번만(presetDone)

  const run = () => {
    setError(null);
    if (!referenceDate) {
      setError('기준일을 입력해 주세요.');
      return;
    }
    try {
      setReport(
        evaluateDisclosure(
          {
            basic: valid.map((r, i) => toVisit(r, i + 1)),
            detail: [],
            prescriptions: [],
            summary: [],
            printedOn: referenceDate,
            warnings: [],
          },
          { referenceDate },
        ),
      );
    } catch (e) {
      setReport(null);
      setError(e instanceof Error ? e.message : '판정에 실패했습니다.');
    }
  };

  return (
    <div className={page.stack}>
      <PageHeader title="고지의무 판정" description="진료 내역으로 표준체·간편체 알릴의무 항목을 판정합니다." />
      <InlineNotice tone="warning">
        참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다. 올린 PDF와 입력한 진료 정보는 이
        기기에서만 읽고 저장·전송하지 않습니다.
      </InlineNotice>
      <Panel as="div" title="심평원 진료정보 PDF">
        <p className={page.note}>
          심평원 &lsquo;내 진료정보 열람&rsquo;에서 받은 PDF(기본진료·세부진료·처방조제·진료정보요약)를 올리면 그
          기록으로 판정합니다. 여러 파일을 함께 올릴 수 있습니다.
        </p>
        <div className={page.group}>
          <TextField
            id="disc-cust"
            label="고객(잠긴 PDF는 이 고객의 생년월일로 자동으로 엽니다)"
            autoComplete="off"
            placeholder="고객 이름"
            value={customerQ || customer?.name || ''}
            onChange={(e) => clearCustomer(e.target.value)}
          />
          {found.data && customerQ ? (
            <ul className={styles.plainList} aria-label="고객 검색 결과">
              {found.data.items.map((c) => (
                <li key={c.id}>
                  <Button variant="secondary" onClick={() => void pickCustomer(c)}>
                    {c.name} {c.rrnMasked ? `· ${c.rrnMasked.slice(0, 6)}` : ''}
                  </Button>
                </li>
              ))}
              {found.data.items.length === 0 ? <li className={page.note}>일치하는 고객이 없습니다.</li> : null}
            </ul>
          ) : null}
          {customer && !customer.birth8 ? (
            <p className={page.note}>
              이 고객은 주민번호가 없어 잠긴 PDF를 열 수 없습니다. 고객 정보에 주민번호를 넣은 뒤 다시 골라 주세요.
            </p>
          ) : null}
          {customer && link?.kind !== 'ok' ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                disabled={link?.kind === 'loading'}
                onClick={() => void openLink(customer.id)}
              >
                고객 링크 조회 결과로 보기
              </Button>
            </div>
          ) : null}
          {link && LINK_NOTE[link.kind] ? <p className={page.note}>{LINK_NOTE[link.kind]}</p> : null}
          {link?.kind === 'error' ? <InlineNotice tone="danger">{link.message}</InlineNotice> : null}
          {link?.kind === 'ok' && !docs.length ? (
            <p className={page.note}>
              고객이 링크로 보낸 심평원 자료({link.range.from} ~ {link.range.to})로 아래에 판정했습니다. PDF를 올리면
              PDF가 우선합니다.
            </p>
          ) : null}
        </div>
        <label className={page.fileLabel}>
          PDF 올리기
          <input type="file" accept="application/pdf,.pdf" multiple onChange={(e) => void addPdfs(e)} />
        </label>
        {pdfs.length ? (
          <ul className={styles.pdfList} aria-label="올린 PDF">
            {pdfs.map((f) => (
              <li key={f.id} className={styles.inline}>
                <StatusBadge tone={PDF_STATUS[f.status].tone}>{PDF_STATUS[f.status].label}</StatusBadge>
                <span className={styles.fileName}>{f.name}</span>
                {f.doc ? <span className={styles.muted}>{HIRA_DOC_LABEL[f.doc.kind]}</span> : null}
                {f.error ? <span className={styles.muted}>{f.error}</span> : null}
                <Button
                  variant="secondary"
                  onClick={() => (setPdfs((fs) => fs.filter((x) => x.id !== f.id)), setReport(null))}
                >
                  빼기
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
      <Panel as="div" title={auto ? '기준일' : '직접 입력'}>
        <Field
          label={`기준일(가입일)${source === 'pdf' ? ' — 비우면 PDF 출력일' : source === 'link' ? ' — 비우면 조회한 날' : ''}`}
          controlId="disc-ref"
        >
          {() => <DatePicker id="disc-ref" aria-label="기준일" value={referenceDate} onChange={setReferenceDate} />}
        </Field>
        {/* PDF·링크 결과가 있으면 그 기록으로만 판정한다(직접 입력과 섞지 않음) */}
        {(auto ? [] : rows).map((r, i) => (
          <fieldset key={i} className={styles.visit}>
            <legend className={styles.legend}>진료 {i + 1}</legend>
            <DatePicker aria-label={`진료일 ${i + 1}`} value={r.date} onChange={(v) => patch(i, { date: v })} />
            <input
              className={control.control}
              aria-label={`의료기관 ${i + 1}`}
              placeholder="의료기관"
              value={r.provider}
              onChange={(e) => patch(i, { provider: e.target.value })}
            />
            <ToggleBadgeGroup
              aria-label={`입원·외래 ${i + 1}`}
              value={r.visitType}
              onChange={(v) => patch(i, { visitType: v })}
              options={[
                { value: '외래', label: '외래' },
                { value: '입원', label: '입원' },
              ]}
            />
            <input
              className={control.control}
              aria-label={`상병코드 ${i + 1}`}
              placeholder="상병코드(예: I10.9)"
              value={r.kcd}
              onChange={(e) => patch(i, { kcd: e.target.value })}
            />
            <input
              className={control.control}
              aria-label={`상병명 ${i + 1}`}
              placeholder="상병명"
              value={r.name}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
            <div className={styles.actions}>
              <input
                className={control.control}
                aria-label={`일수 ${i + 1}`}
                inputMode="numeric"
                placeholder="입원·내원일수"
                value={r.days}
                onChange={(e) => patch(i, { days: e.target.value.replace(/[^\d]/g, '') })}
              />
              {rows.length > 1 ? (
                <Button variant="secondary" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                  삭제
                </Button>
              ) : null}
            </div>
          </fieldset>
        ))}
        <div className={styles.actions}>
          {auto ? null : (
            <Button variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
              진료 추가
            </Button>
          )}
          {auto ? null : <Button onClick={run}>판정</Button>}
        </div>
        {source === 'pdf' ? (
          <p className={page.note}>PDF 기록으로 아래에 바로 판정했습니다. 기준일을 바꾸면 다시 계산합니다.</p>
        ) : null}
        {(auto ? auto.error : error) ? <InlineNotice tone="danger">{auto ? auto.error : error}</InlineNotice> : null}
      </Panel>

      {report ? (
        <Panel title={`결과(기준일 ${report.referenceDate})`} aria-label="판정 결과">
          {report.dataFrom ? (
            <p className={styles.caption}>
              자료 {report.dataFrom} ~ {report.dataTo}
            </p>
          ) : null}
          <div className={page.stack}>
            <div className={styles.actions}>
              {(['disclose', 'check', 'skip'] as const).map((v) => (
                <StatusBadge key={v} tone={VERDICT[v].tone}>
                  {VERDICT[v].label}
                </StatusBadge>
              ))}
            </div>
            <h3 className={styles.sectionTitle}>표준체</h3>
            {report.standard.map((q) => (
              <Question key={q.id} q={q} />
            ))}
            <h3 className={styles.sectionTitle}>간편체</h3>
            {report.simplified.map((q) => (
              <Question key={q.id} q={q} />
            ))}
            {report.warnings.map((w) => (
              <InlineNotice key={w} tone="warning">
                {w}
              </InlineNotice>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
