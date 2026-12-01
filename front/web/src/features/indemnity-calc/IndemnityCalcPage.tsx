import { useMemo, useState } from 'react';
import {
  SILSON_GENERATIONS,
  SILSON_GENERATION_LABELS,
  SILSON_GRADES,
  SILSON_GRADE_LABELS,
  SILSON_NONCOVERED_KINDS,
  SILSON_NONCOVERED_LABELS,
  SILSON_WARNING_LABELS,
  calculateSilson,
  type SilsonCareType,
  type SilsonGeneration,
  type SilsonGrade,
  type SilsonNonCoveredKind,
} from '@bozone/shared';
import { InlineNotice, PageHeader, ToggleBadgeGroup } from '@bozone/ui';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@bozone/ui/shadcn';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const CARE: { value: SilsonCareType; label: string }[] = [
  { value: 'outpatient', label: '통원' },
  { value: 'inpatient', label: '입원' },
];
type Amounts = Record<'covered' | SilsonNonCoveredKind, string>;
const toWon = (s: string) => (s.trim() === '' ? 0 : Number(s));

/** 실손 예상 보험금 계산기(UX-31). 입력은 브라우저 안에서만 계산하고 저장·전송하지 않는다. */
export function IndemnityCalcPage() {
  const [generation, setGeneration] = useState<SilsonGeneration>('gen4');
  const [careType, setCareType] = useState<SilsonCareType>('outpatient');
  const [grade, setGrade] = useState<SilsonGrade>('clinic');
  const [amounts, setAmounts] = useState<Amounts>({ covered: '', general: '', manual: '', injection: '', mri: '' });

  const result = useMemo(
    () =>
      calculateSilson({
        generation,
        careType,
        grade,
        coveredSelfPay: toWon(amounts.covered),
        nonCovered: SILSON_NONCOVERED_KINDS.map((kind) => ({ kind, amount: toWon(amounts[kind]) })).filter(
          (n) => n.amount !== 0,
        ),
      }),
    [generation, careType, grade, amounts],
  );
  const field = (key: keyof Amounts, label: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`calc-${key}`}>{label}</Label>
      <Input
        id={`calc-${key}`}
        inputMode="numeric"
        placeholder="0"
        value={amounts[key]}
        onChange={(e) => setAmounts((a) => ({ ...a, [key]: e.target.value.replace(/[^\d]/g, '') }))}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="실손 계산기" description="영수증 금액으로 실손의료보험 예상 지급액을 계산합니다." />
      <InlineNotice tone="warning">예상치이며 실제 지급액은 약관과 보험사 심사로 정해집니다.</InlineNotice>
      <Card>
        <CardHeader>
          <CardTitle>입력</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">세대</span>
            <ToggleBadgeGroup
              aria-label="실손 세대"
              value={generation}
              onChange={setGeneration}
              options={SILSON_GENERATIONS.map((g) => ({ value: g, label: SILSON_GENERATION_LABELS[g] }))}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">진료 구분</span>
            <ToggleBadgeGroup aria-label="입원·통원" value={careType} onChange={setCareType} options={CARE} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">의료기관 종별</span>
            <ToggleBadgeGroup
              aria-label="의료기관 종별"
              value={grade}
              onChange={setGrade}
              options={SILSON_GRADES.map((g) => ({ value: g, label: SILSON_GRADE_LABELS[g] }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field('covered', '급여 본인부담금(원)')}
            {SILSON_NONCOVERED_KINDS.map((k) => field(k, `${SILSON_NONCOVERED_LABELS[k]}(원)`))}
          </div>
        </CardContent>
      </Card>

      <Card aria-label="계산 결과">
        <CardHeader>
          <CardTitle>결과</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <div>
              <dt className="text-muted-foreground">예상 지급액</dt>
              <dd data-testid="total-payout" className="text-lg font-semibold">
                {won(result.totalPayout)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">공제(본인 부담)</dt>
              <dd data-testid="total-deductible" className="text-lg font-semibold">
                {won(result.totalDeductible)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">대상 금액</dt>
              <dd className="text-lg font-semibold">{won(result.totalAmount)}</dd>
            </div>
          </dl>
          {result.lines.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>항목</TableHead>
                  <TableHead>대상</TableHead>
                  <TableHead>공제</TableHead>
                  <TableHead>지급</TableHead>
                  <TableHead>계산식</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.lines.map((l) => (
                  <TableRow key={l.key}>
                    <TableCell>{l.label}</TableCell>
                    <TableCell>{won(l.amount)}</TableCell>
                    <TableCell>{won(l.deductible)}</TableCell>
                    <TableCell>{won(l.payout)}</TableCell>
                    <TableCell className="whitespace-normal">{l.formula}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">금액을 입력하면 줄별 내역이 보입니다.</p>
          )}
          {result.warnings.map((w) => (
            <InlineNotice key={w} tone="warning">
              {SILSON_WARNING_LABELS[w]}
            </InlineNotice>
          ))}
          {result.unverified.length > 0 ? (
            <InlineNotice tone="info" title="확인 필요 기준">
              <ul className="list-disc pl-4">
                {result.unverified.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </InlineNotice>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
