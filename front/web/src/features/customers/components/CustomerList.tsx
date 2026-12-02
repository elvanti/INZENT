import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { maskPhone } from '@bozone/shared';
import { EmptyState, InlineNotice, PageHeader, StatusBadge } from '@bozone/ui';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@bozone/ui/shadcn';
import { useListCustomersQuery } from '../api';
import { errorOf } from '../../../platform/api/errors';

const PAGE = 20;
type Sort = 'name' | 'recent';

/** 고객 목록(검색·정렬·페이지) */
export function CustomerList() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [page, setPage] = useState(0);
  const list = useListCustomersQuery({ q: query || undefined, sort, limit: PAGE, offset: page * PAGE });
  const total = list.currentData?.total ?? 0;
  // 뒤 페이지가 (그 사이 삭제로) 비었으면 앞 페이지로 물러난다(페이지 단추가 사라져 돌아갈 수 없게 되지 않게)
  const emptyLater = page > 0 && list.currentData?.items.length === 0;
  useEffect(() => {
    if (emptyLater) setPage((p) => Math.max(0, Math.min(p - 1, Math.ceil(total / PAGE) - 1)));
  }, [emptyLater, total]);

  return (
    <>
      <PageHeader title="고객" actions={<Button onClick={() => navigate('/customers/new')}>고객 등록</Button>} />
      <div className="mb-3 flex items-center gap-2">
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setQuery(q.trim());
          }}
        >
          <Input
            aria-label="이름·전화번호 검색"
            placeholder="이름·전화번호 검색"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={50}
          />
          <Button type="submit" variant="secondary">
            검색
          </Button>
        </form>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="정렬·필터">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M3 4h18l-7 8v6l-4 2v-8z" strokeLinejoin="round" />
              </svg>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>정렬</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(v) => {
                setSort(v as Sort);
                setPage(0);
              }}
            >
              <DropdownMenuRadioItem value="name">이름순</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="recent">최근 수정순</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0}>
              <Button variant="outline" disabled>
                일괄 업로드
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>준비 중</TooltipContent>
        </Tooltip>
      </div>
      {list.isError ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(list.error).message}
        </InlineNotice>
      ) : !list.currentData ? (
        <p role="status" className="text-sm text-muted-foreground">
          불러오는 중…
        </p>
      ) : list.currentData.items.length === 0 ? (
        <EmptyState title={query ? `'${query}'에 맞는 고객이 없습니다.` : '아직 등록한 고객이 없습니다.'} />
      ) : (
        <>
          <p className="mb-1 text-sm text-muted-foreground" aria-live="polite">
            {total}명
          </p>
          <Table aria-label="고객 목록">
            <TableHeader>
              <TableRow className="h-10">
                <TableHead>이름</TableHead>
                <TableHead>생년월일·주민번호</TableHead>
                <TableHead>휴대폰</TableHead>
                <TableHead>성별</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.currentData.items.map((c) => (
                <TableRow key={c.id} className="h-10">
                  <TableCell className="py-0 font-medium">
                    <Link to={`/customers/${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                  </TableCell>
                  <TableCell className="py-0 text-muted-foreground">{c.rrnMasked || c.birthDate || '-'}</TableCell>
                  <TableCell className="py-0 text-muted-foreground">{maskPhone(c.phone) || '-'}</TableCell>
                  <TableCell className="py-0">
                    {c.gender ? <StatusBadge>{c.gender === 'M' ? '남' : '여'}</StatusBadge> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {total > PAGE ? (
            <div className="mt-3 flex items-center justify-center gap-3">
              <Button variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                이전
              </Button>
              <span className="text-sm text-muted-foreground">
                {page + 1} / {Math.ceil(total / PAGE)}
              </span>
              <Button variant="outline" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>
                다음
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
