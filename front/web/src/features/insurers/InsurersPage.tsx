import { useState } from 'react';
import {
  INSURERS,
  INSURER_CATEGORIES,
  INSURER_CATEGORY_LABELS,
  filterInsurers,
  safeUrl,
  telHref,
  type PortalTab,
} from '@bozone/shared';
import { EmptyState, InlineNotice, PageHeader, StatusBadge, ToggleBadgeGroup } from '@bozone/ui';
import { Button, Card, CardContent, CardHeader, CardTitle, Input } from '@bozone/ui/shadcn';
import { useListInsurersQuery } from './api';

const TABS: { value: PortalTab; label: string }[] = [
  { value: 'all', label: '전체' },
  ...INSURER_CATEGORIES.map((c) => ({ value: c as PortalTab, label: INSURER_CATEGORY_LABELS[c] })),
];
const FAX_MODE = {
  fixed: '청구 팩스 고정',
  customer_issued: '고객별 팩스 발급',
  online_only: '앱·온라인 접수만',
  unknown: '팩스 방식 미확인',
} as const;

/** 보험사 목록(UX-34). 포털 데이터(shared)에 서버 등록 정보(GET /v1/insurers)의 팩스 방식을 이름으로 맞춰 덧붙인다. */
export function InsurersPage() {
  const [tab, setTab] = useState<PortalTab>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const nonLife = useListInsurersQuery({ line: 'non_life' });
  const life = useListInsurersQuery({ line: 'life' });
  const modeByName = new Map(
    [...(nonLife.data?.items ?? []), ...(life.data?.items ?? [])].flatMap((i) => [
      [i.name, i.claimFaxMode] as const,
      [i.shortName, i.claimFaxMode] as const,
    ]),
  );
  const list = filterInsurers(tab, query, [], INSURERS);

  // 클립보드가 없거나 거부되면 '복사했습니다'를 띄우지 않는다
  const copy = async (number: string) => {
    try {
      if (!navigator.clipboard) return;
      await navigator.clipboard.writeText(number);
      setCopied(number);
    } catch {
      // 권한 거부 등 — 복사되지 않았으니 알리지 않는다
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="보험사 목록" description="보험사별 설계·약관 포털, 고객센터, 청구 팩스를 찾습니다." />
      <InlineNotice tone="info">
        번호와 주소는 정리된 자료 기준이며 바뀔 수 있습니다. 사용 전 확인해 주세요.
      </InlineNotice>
      <Input
        aria-label="보험사 검색"
        placeholder="보험사 이름·초성 검색(예: 삼성, ㅅㅅ)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ToggleBadgeGroup aria-label="보험사 분류" value={tab} onChange={setTab} options={TABS} />
      {copied ? (
        <p role="status" className="text-sm text-muted-foreground">
          복사했습니다: {copied}
        </p>
      ) : null}
      {list.length === 0 ? (
        <EmptyState title="검색 결과가 없습니다." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {list.map((i) => {
            const mode = modeByName.get(i.name);
            return (
              <li key={i.id}>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {i.name}
                      <StatusBadge>{INSURER_CATEGORY_LABELS[i.category]}</StatusBadge>
                      {mode ? <StatusBadge tone="info">{FAX_MODE[mode]}</StatusBadge> : null}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2 text-sm">
                    <div className="flex flex-wrap gap-2">
                      {[...i.design, ...i.policy].map((l) => {
                        const href = safeUrl(l.url);
                        return href ? (
                          <a
                            key={l.url}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary underline"
                          >
                            {l.label}
                          </a>
                        ) : null;
                      })}
                    </div>
                    {i.phones.map((p) => {
                      const tel = telHref(p.number);
                      return (
                        <div key={p.label + p.number}>
                          {p.label}:{' '}
                          {tel ? (
                            <a href={tel} className="text-primary underline">
                              {p.number}
                            </a>
                          ) : (
                            p.number
                          )}
                        </div>
                      );
                    })}
                    {i.fax.map((f) => (
                      <div key={f.label + f.number} className="flex items-center gap-2">
                        <span>
                          팩스 {f.label}: {f.number}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`${i.name} 팩스 번호 복사`}
                          onClick={() => void copy(f.number)}
                        >
                          복사
                        </Button>
                      </div>
                    ))}
                    {i.fax.length === 0 && i.faxNote ? <p className="text-muted-foreground">{i.faxNote}</p> : null}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
