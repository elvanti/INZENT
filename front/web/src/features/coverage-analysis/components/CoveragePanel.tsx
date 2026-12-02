import { useState } from 'react';
import { formatKoreanWon } from '@bozone/shared';
import { InlineNotice, MaskedText, StatusBadge, type StatusTone } from '@bozone/ui';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@bozone/ui/shadcn';
import { SAMPLE_POLICY_TEXT, maskRrn, maskRrnFull, runAnalysis, type CoverageResult } from '../model/analysis';

const DIAGNOSIS_TONE: Record<string, StatusTone> = { 충분: 'success', 부족: 'warning', 미가입: 'neutral' };

export function CoveragePanel() {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(true);
  const [result, setResult] = useState<CoverageResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyMatched, setOnlyMatched] = useState(true);

  const analyze = () => {
    try {
      setResult(runAnalysis(text));
      setError(null);
      setEditing(false);
      setOpen(false); // 성공하면 입력 영역을 자동으로 접는다
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : '분석하지 못했습니다.');
    }
  };

  const rows = result ? result.rows.filter((r) => !onlyMatched || r.matchedRiderCount > 0) : [];
  const subscribed = result ? result.rows.filter((r) => r.matchedRiderCount > 0).length : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <InlineNotice>입력 내용은 저장되지 않습니다. 화면을 닫으면 사라집니다.</InlineNotice>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" className="shrink-0">
              사용법 보기
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>보장분석 사용법</DialogTitle>
              <DialogDescription>
                증권 텍스트를 붙여 넣고 [분석]을 누르면 가입 보장과 권장 금액을 비교한 분석 결과가 나옵니다.
              </DialogDescription>
            </DialogHeader>
            <div className="flex aspect-video items-center justify-center rounded-md bg-muted text-sm text-muted-foreground">
              영상 준비 중
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Collapsible open={open} onOpenChange={setOpen}>
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">증권 텍스트</CardTitle>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm">
                {open ? '입력 접기' : '입력 다시 열기'}
              </Button>
            </CollapsibleTrigger>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="flex flex-col gap-3">
              {editing ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="coverage-policy-text">증권 텍스트</Label>
                  <Textarea
                    id="coverage-policy-text"
                    rows={8}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="보험 증권 복사 텍스트를 붙여 넣으세요."
                  />
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  {/* 주민번호 뒷자리 7자리 전부 가림(입력 미리보기 규칙). 마스킹은 analysis 유틸, MaskedText는 표시만 */}
                  <MaskedText multiline aria-label="입력 원문(주민번호 가림)">
                    {maskRrnFull(text)}
                  </MaskedText>
                  <Button variant="outline" onClick={() => setEditing(true)}>
                    수정
                  </Button>
                </div>
              )}
              <div className="flex gap-2">
                <Button onClick={analyze}>분석</Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setText(SAMPLE_POLICY_TEXT);
                    setEditing(false);
                  }}
                >
                  샘플 넣기
                </Button>
              </div>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {error && <InlineNotice tone="danger">{error}</InlineNotice>}

      {result && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">분석 결과</h2>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button variant="outline" disabled>
                      저장
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>곧 제공</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <section aria-label="분석 결과 요약" className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardDescription>증권</CardDescription>
                <CardTitle className="text-base">{maskRrn(result.policy.productName)}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                월 {result.policy.monthlyPremium.toLocaleString('ko-KR')}원 · {result.policy.status}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>가입 특약</CardDescription>
                <CardTitle>{result.policy.riders.length}건</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>미가입 항목</CardDescription>
                <CardTitle>{result.rows.length - subscribed}건</CardTitle>
              </CardHeader>
            </Card>
          </section>
          {result.warnings.length > 0 && (
            <InlineNotice tone="warning">
              <ul className="list-disc pl-4">
                {result.warnings.map((w) => (
                  <li key={w}>{maskRrn(w)}</li>
                ))}
              </ul>
            </InlineNotice>
          )}
          <Card role="region" aria-label="가입 특약">
            <CardHeader>
              <CardTitle className="text-base">가입 특약</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>원문</TableHead>
                    <TableHead>분류</TableHead>
                    <TableHead>보장금액</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.policy.riders.map((r) => (
                    <TableRow key={r.riderId}>
                      <TableCell className="whitespace-normal">{maskRrn(r.originalRawName)}</TableCell>
                      <TableCell>{r.isMatched ? r.riderName : '미분류'}</TableCell>
                      <TableCell>{formatKoreanWon(r.coverageAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Card role="region" aria-label="보장별 분석">
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">보장별 분석</CardTitle>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="coverage-only-matched"
                  checked={onlyMatched}
                  onCheckedChange={(v) => setOnlyMatched(v === true)}
                />
                <Label htmlFor="coverage-only-matched">가입된 항목만 보기</Label>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>보장</TableHead>
                    <TableHead>현재</TableHead>
                    <TableHead>권장</TableHead>
                    <TableHead>부족</TableHead>
                    <TableHead>진단</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.standardCode}>
                      <TableCell>{r.standardName}</TableCell>
                      <TableCell>{formatKoreanWon(r.currentAmount)}</TableCell>
                      <TableCell>{formatKoreanWon(r.recommendedAmount)}</TableCell>
                      <TableCell>{formatKoreanWon(r.shortageAmount)}</TableCell>
                      <TableCell>
                        <StatusBadge tone={DIAGNOSIS_TONE[r.diagnosis] ?? 'neutral'}>{r.diagnosis}</StatusBadge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
