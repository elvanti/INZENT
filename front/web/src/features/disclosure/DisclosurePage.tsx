import { useMemo, useState } from 'react';
import {
  evaluateDisclosure,
  type BasicVisit,
  type DisclosureReport,
  type Finding,
  type QuestionResult,
  type Verdict,
} from '@bozone/shared';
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
 * 고지의무 판정 화면(UX-33). 진료 내역을 직접 입력해 엔진(hira-disclosure)으로 판정한다.
 * 심평원 PDF는 엔진 밖(pdf.js)에서 글자 조각을 뽑아야 해서 이 화면에서는 받지 않는다. 입력은 저장·전송하지 않는다.
 */
export function DisclosurePage() {
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [report, setReport] = useState<DisclosureReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const valid = useMemo(() => rows.filter((r) => r.date), [rows]);
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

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
        참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다. 입력한 진료 정보는 저장되지 않습니다.
      </InlineNotice>
      <Card>
        <CardHeader>
          <CardTitle>입력</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="disc-ref">기준일(가입일)</Label>
            <DatePicker id="disc-ref" aria-label="기준일" value={referenceDate} onChange={setReferenceDate} />
          </div>
          {rows.map((r, i) => (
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
            <Button variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
              진료 추가
            </Button>
            <Button onClick={run}>판정</Button>
          </div>
          {error ? <InlineNotice tone="danger">{error}</InlineNotice> : null}
        </CardContent>
      </Card>

      {report ? (
        <Card aria-label="판정 결과">
          <CardHeader>
            <CardTitle>결과(기준일 {report.referenceDate})</CardTitle>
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
