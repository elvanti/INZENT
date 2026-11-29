import { useMemo, useState, type ChangeEvent } from 'react';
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
} from '@bozone/shared';
import { generatedApi } from '../../platform/api/generated';
import { PdfOpenError, readHiraPdf } from './pdf';
import { DatePicker, InlineNotice, PageHeader, StatusBadge, ToggleBadgeGroup, type StatusTone } from '@bozone/ui';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from '@bozone/ui/shadcn';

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
  'need-password': { label: '비밀번호 필요', tone: 'warning' },
  'wrong-password': { label: '비밀번호 틀림', tone: 'warning' },
  error: { label: '읽기 실패', tone: 'danger' },
};

// 고객 고르기: 고객 feature 엔드포인트를 생성 훅으로 직접 쓴다(claims 와 같은 방식)
const { useListCustomersQuery } = generatedApi;
/**
 * 심평원 PDF 비밀번호 = 생년월일 8자리(YYYYMMDD). 실제 잠긴 파일 4개로 확인(2026-11-29, 앞 6자리로는 안 열림).
 * rrnMasked 는 '920408-1******' — 뒤 첫 숫자로 1900·2000년대를 가려 8자리를 만든다.
 */
const passwordsOf = (rrnMasked: string): string[] => {
  const birth = /^\d{6}/.test(rrnMasked)
    ? deriveFromRrn(rrnMasked.slice(0, 6), rrnMasked.charAt(7))?.birthDate.replaceAll('-', '')
    : undefined;
  return birth ? [birth] : [];
};

/** 비밀번호 후보를 차례로 넣어 본다(잠기지 않은 파일은 아무 비밀번호로도 열린다). 후보가 없으면 그냥 연다. */
async function openPdf(f: PdfFile, passwords: string[]): Promise<Partial<PdfFile>> {
  const tries = [...new Set(passwords.filter(Boolean))];
  let locked: Partial<PdfFile> = {};
  for (const pw of tries.length ? tries : ['']) {
    try {
      return { status: 'ok', doc: parseHiraDocument(await readHiraPdf(f.bytes, pw), f.name), error: undefined };
    } catch (e) {
      if (!(e instanceof PdfOpenError))
        return { status: 'error', error: e instanceof Error ? e.message : '읽지 못했습니다.' };
      if (e.code === 'NOT_PDF') return { status: 'error', error: e.message };
      locked = { status: e.code === 'NEED_PASSWORD' ? 'need-password' : 'wrong-password', error: e.message };
    }
  }
  return locked;
}

function FindingItem({ f }: { f: Finding }) {
  const v = VERDICT[f.verdict];
  return (
    <li className="flex flex-col gap-1 rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={v.tone}>{v.label}</StatusBadge>
        <span className="font-medium">
          {f.kcd} {f.diseaseName}
        </span>
      </div>
      <ul className="list-disc pl-5 text-muted-foreground">
        {f.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </li>
  );
}

function Question({ q }: { q: QuestionResult }) {
  return (
    <section className="flex flex-col gap-2" aria-label={`${q.id} ${q.label}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">
          {q.id}. {q.label}
        </h3>
        <StatusBadge tone={ANSWER_TONE[q.answer]}>{q.answer}</StatusBadge>
        <span className="text-xs text-muted-foreground">
          {q.from} ~ {q.to}
        </span>
      </div>
      {q.findings.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {q.findings.map((f) => (
            <FindingItem key={`${f.groupKey}-${f.verdict}`} f={f} />
          ))}
        </ul>
      ) : null}
      {q.notes.map((n) => (
        <p key={n} className="text-xs text-muted-foreground">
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
  const [password, setPassword] = useState('');
  const [customerQ, setCustomerQ] = useState('');
  const [customer, setCustomer] = useState<{ name: string; passwords: string[] } | null>(null);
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
  const report = docs.length ? (pdfResult?.report ?? null) : manualReport;
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const patchPdf = (id: number, p: Partial<PdfFile>) =>
    setPdfs((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));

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
    setReport(null);
    setPdfs((fs) => [...fs, ...added]);
    for (const f of added) patchPdf(f.id, await openPdf(f, [password, ...(customer?.passwords ?? [])]));
  };
  const retryLocked = async (passwords = customer?.passwords ?? []) => {
    for (const f of pdfs.filter((x) => x.status === 'need-password' || x.status === 'wrong-password')) {
      patchPdf(f.id, { status: 'reading' });
      patchPdf(f.id, await openPdf(f, [password, ...passwords]));
    }
  };
  const pickCustomer = (c: { name: string; rrnMasked: string }) => {
    const passwords = passwordsOf(c.rrnMasked);
    setCustomer({ name: c.name, passwords });
    setCustomerQ('');
    // 이미 올려 둔 잠긴 파일을 이 고객의 생년월일로 바로 다시 연다
    if (passwords.length) void retryLocked(passwords);
  };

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
    <div className="flex flex-col gap-4">
      <PageHeader title="고지의무 판정" description="진료 내역으로 표준체·간편체 알릴의무 항목을 판정합니다." />
      <InlineNotice tone="warning">
        참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다. 올린 PDF와 입력한 진료 정보는 이
        기기에서만 읽고 저장·전송하지 않습니다.
      </InlineNotice>
      <Card>
        <CardHeader>
          <CardTitle>심평원 진료정보 PDF</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            심평원 &lsquo;내 진료정보 열람&rsquo;에서 받은 PDF(기본진료·세부진료·처방조제·진료정보요약)를 올리면 그
            기록으로 판정합니다. 여러 파일을 함께 올릴 수 있습니다.
          </p>
          <div className="flex flex-col gap-1">
            <Label htmlFor="disc-cust">고객(잠긴 PDF는 이 고객의 생년월일로 자동으로 엽니다)</Label>
            <Input
              id="disc-cust"
              autoComplete="off"
              placeholder="고객 이름"
              value={customerQ || customer?.name || ''}
              onChange={(e) => (setCustomerQ(e.target.value), setCustomer(null))}
            />
            {found.data && customerQ ? (
              <ul className="flex flex-col gap-1" aria-label="고객 검색 결과">
                {found.data.items.map((c) => (
                  <li key={c.id}>
                    <Button variant="secondary" onClick={() => pickCustomer(c)}>
                      {c.name} {c.rrnMasked ? `· ${c.rrnMasked.slice(0, 6)}` : ''}
                    </Button>
                  </li>
                ))}
                {found.data.items.length === 0 ? (
                  <li className="text-sm text-muted-foreground">일치하는 고객이 없습니다.</li>
                ) : null}
              </ul>
            ) : null}
            {customer && !customer.passwords.length ? (
              <p className="text-sm text-muted-foreground">
                이 고객은 주민번호가 없어 자동으로 열 수 없습니다. 아래에 비밀번호를 넣어 주세요.
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="disc-pdf">PDF 올리기</Label>
            <Input id="disc-pdf" type="file" accept="application/pdf,.pdf" multiple onChange={(e) => void addPdfs(e)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="disc-pw">PDF 비밀번호(생년월일 8자리, 자동으로 안 열릴 때만)</Label>
            <div className="flex gap-2">
              <Input
                id="disc-pw"
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button
                variant="secondary"
                disabled={!pdfs.some((f) => f.status === 'need-password' || f.status === 'wrong-password')}
                onClick={() => void retryLocked()}
              >
                다시 열기
              </Button>
            </div>
          </div>
          {pdfs.length ? (
            <ul className="flex flex-col gap-1 text-sm" aria-label="올린 PDF">
              {pdfs.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={PDF_STATUS[f.status].tone}>{PDF_STATUS[f.status].label}</StatusBadge>
                  <span className="break-all">{f.name}</span>
                  {f.doc ? <span className="text-muted-foreground">{HIRA_DOC_LABEL[f.doc.kind]}</span> : null}
                  {f.error ? <span className="text-muted-foreground">{f.error}</span> : null}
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
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{docs.length ? '기준일' : '직접 입력'}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="disc-ref">기준일(가입일){docs.length ? ' — 비우면 PDF 출력일' : ''}</Label>
            <DatePicker id="disc-ref" aria-label="기준일" value={referenceDate} onChange={setReferenceDate} />
          </div>
          {/* PDF를 올렸으면 PDF 기록으로만 판정한다(직접 입력과 섞지 않음) */}
          {(docs.length ? [] : rows).map((r, i) => (
            <fieldset key={i} className="grid gap-2 rounded-md border p-3 sm:grid-cols-3">
              <legend className="px-1 text-xs text-muted-foreground">진료 {i + 1}</legend>
              <DatePicker aria-label={`진료일 ${i + 1}`} value={r.date} onChange={(v) => patch(i, { date: v })} />
              <Input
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
              <Input
                aria-label={`상병코드 ${i + 1}`}
                placeholder="상병코드(예: I10.9)"
                value={r.kcd}
                onChange={(e) => patch(i, { kcd: e.target.value })}
              />
              <Input
                aria-label={`상병명 ${i + 1}`}
                placeholder="상병명"
                value={r.name}
                onChange={(e) => patch(i, { name: e.target.value })}
              />
              <div className="flex gap-2">
                <Input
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
          <div className="flex gap-2">
            {docs.length ? null : (
              <Button variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
                진료 추가
              </Button>
            )}
            {docs.length ? null : <Button onClick={run}>판정</Button>}
          </div>
          {docs.length ? (
            <p className="text-sm text-muted-foreground">
              PDF 기록으로 아래에 바로 판정했습니다. 기준일을 바꾸면 다시 계산합니다.
            </p>
          ) : null}
          {(docs.length ? pdfResult?.error : error) ? (
            <InlineNotice tone="danger">{docs.length ? pdfResult?.error : error}</InlineNotice>
          ) : null}
        </CardContent>
      </Card>

      {report ? (
        <Card aria-label="판정 결과">
          <CardHeader>
            <CardTitle>결과(기준일 {report.referenceDate})</CardTitle>
            {report.dataFrom ? (
              <p className="text-xs text-muted-foreground">
                자료 {report.dataFrom} ~ {report.dataTo}
              </p>
            ) : null}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex gap-2 text-xs text-muted-foreground">
              {(['disclose', 'check', 'skip'] as const).map((v) => (
                <StatusBadge key={v} tone={VERDICT[v].tone}>
                  {VERDICT[v].label}
                </StatusBadge>
              ))}
            </div>
            <h2 className="text-base font-semibold">표준체</h2>
            {report.standard.map((q) => (
              <Question key={q.id} q={q} />
            ))}
            <h2 className="text-base font-semibold">간편체</h2>
            {report.simplified.map((q) => (
              <Question key={q.id} q={q} />
            ))}
            {report.warnings.map((w) => (
              <InlineNotice key={w} tone="warning">
                {w}
              </InlineNotice>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
