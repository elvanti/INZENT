import { useState } from 'react';
import { skipToken } from '@reduxjs/toolkit/query';
import { Notice, PageHeader, Panel } from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import page from '@inzent/ui/styles/page.module.css';
import { useSearchDiseasesQuery } from './api';
import { DataStatus } from './components/DataStatus';
import { Pager, SearchForm } from './components/SearchForm';
import styles from './components/reference-search.module.css';
import { pageCount, searchErrorText } from './model/search';

/** 질병코드 검색(심평원 질병정보서비스, KCD). 병명이나 코드(I10, K35.8)로 찾는다 */
export function DiseaseSearchPage() {
  const [q, setQ] = useState('');
  const [p, setP] = useState(1);
  const res = useSearchDiseasesQuery(q ? { q, page: p } : skipToken);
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
      <PageHeader title="질병코드 검색" description="병명이나 질병코드(KCD)로 찾습니다. 예: 고혈압, I10, K35" />
      <Panel as="div">
        <SearchForm id="disease-q" label="병명 또는 질병코드" placeholder="고혈압 또는 I10" onSearch={search} />
        <DataStatus datasets={['disease']} />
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
        <Notice>&lsquo;{q}&rsquo;에 맞는 질병이 없습니다.</Notice>
      ) : (
        <Panel title={`검색 결과 ${res.currentData.total.toLocaleString('ko-KR')}건`} aria-label="검색 결과">
          <div className={page.tableWrap}>
            <table className={listStyles.table}>
              <thead>
                <tr>
                  <th scope="col">코드</th>
                  <th scope="col">병명</th>
                </tr>
              </thead>
              <tbody>
                {res.currentData.items.map((d) => (
                  <tr key={d.code}>
                    <td className={styles.code}>{d.code}</td>
                    <td className={listStyles.cellWrap}>
                      {d.name}
                      {d.aliases ? <span className={styles.aliases}>다른 이름: {d.aliases}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={p} pages={pageCount(res.currentData.total)} onPage={setP} />
          <p className={page.note}>출처: 건강보험심사평가원 상병마스터·질병정보서비스(공공데이터포털)</p>
        </Panel>
      )}
    </div>
  );
}
