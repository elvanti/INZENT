import { useState } from 'react';
import { skipToken } from '@reduxjs/toolkit/query';
import { Badge, Notice, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useSearchDrugsQuery } from './api';
import { DataStatus } from './components/DataStatus';
import { Pager, SearchForm } from './components/SearchForm';
import styles from './components/reference-search.module.css';
import { atcClassName } from './model/atc';
import { pageCount, searchErrorText } from './model/search';

const DETAIL = [
  ['efficacy', '효능'],
  ['usage', '사용법'],
  ['warning', '사용 전 꼭 알아야 할 내용'],
  ['caution', '주의사항'],
  ['interaction', '함께 먹으면 안 되는 약·음식'],
  ['sideEffect', '부작용'],
  ['storage', '보관법'],
] as const;

/** 약 검색(식약처 e약은요). 제품명으로 찾고, 효능·용법·주의사항을 펼쳐 본다 */
export function DrugSearchPage() {
  const [q, setQ] = useState('');
  const [p, setP] = useState(1);
  const res = useSearchDrugsQuery(q ? { q, page: p } : skipToken);
  // 같은 검색어·같은 쪽을 다시 찾으면 상태가 그대로라 새 요청이 없다(실패 뒤 다시 찾기) → 직접 다시 부른다
  const search = (v: string) => {
    if (v === q && p === 1) void res.refetch();
    else {
      setQ(v);
      setP(1);
    }
  };
  return (
    <div className={page.stack}>
      <PageHeader
        title="약 검색"
        description="제품명으로 찾습니다(처방약 포함). 일반의약품은 효능·사용법·주의사항도 보입니다. 예: 타이레놀"
      />
      <Panel as="div">
        <SearchForm id="drug-q" label="약 이름(제품명)" placeholder="타이레놀" onSearch={search} />
        <DataStatus datasets={['drug_product']} />
      </Panel>
      {!q ? null : res.isError ? (
        <Notice role="alert" tone="danger">
          {searchErrorText(res.error)}
        </Notice>
      ) : !res.currentData ? (
        <p role="status" className={page.note}>
          찾는 중…
        </p>
      ) : res.currentData.items.length === 0 ? (
        <Notice>&lsquo;{q}&rsquo;에 맞는 약이 없습니다. 제품명 일부로 찾아 보세요.</Notice>
      ) : (
        <Panel title={`검색 결과 ${res.currentData.total.toLocaleString('ko-KR')}건`} aria-label="검색 결과">
          <ul className={page.list}>
            {res.currentData.items.map((d) => (
              <li key={d.itemSeq}>
                <details className={styles.drug}>
                  <summary>
                    <span className={styles.drugName}>{d.name}</span>
                    <span className={styles.drugCompany}>{d.company}</span>
                    {d.rxType ? (
                      <Badge tone={d.rxType === '전문의약품' ? 'warning' : 'neutral'}>{d.rxType}</Badge>
                    ) : null}
                    {d.form ? <Badge>{d.form}</Badge> : null}
                    {atcClassName(d.atc) ? (
                      <Badge tone="info" title={`ATC ${d.atc} · WHO 약효 분류`}>
                        {atcClassName(d.atc)}
                      </Badge>
                    ) : null}
                  </summary>
                  {DETAIL.some(([k]) => d[k]) ? (
                    <dl className={styles.drugBody}>
                      {DETAIL.filter(([k]) => d[k]).map(([k, label]) => (
                        <div key={k}>
                          <dt>{label}</dt>
                          <dd>{d[k]}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className={styles.moreNote}>
                      효능·사용법 설명이 없는 약입니다(e약은요는 일반의약품 위주). 처방약은 의사·약사 안내를 따르세요.
                    </p>
                  )}
                </details>
              </li>
            ))}
          </ul>
          <Pager page={p} pages={pageCount(res.currentData.total)} onPage={setP} />
          <p className={page.note}>
            출처: 건강보험심사평가원 의약품 마스터·식품의약품안전처 의약품개요정보(e약은요, 공공데이터포털)
          </p>
        </Panel>
      )}
    </div>
  );
}
