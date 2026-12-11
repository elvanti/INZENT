import { useState, type FormEvent } from 'react';
import { skipToken } from '@reduxjs/toolkit/query';
import { HIRA_DEPARTMENTS, HIRA_HOSPITAL_KINDS, HIRA_SIDO, type CodeOption } from '@inzent/shared';
import { Badge, Button, Notice, Panel, Select, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useSearchHospitalsQuery, useSearchPharmaciesQuery } from '../api';
import {
  EMPTY_FILTER,
  homepageHref,
  isNarrowed,
  openedText,
  telHref,
  toArgs,
  type FacilityFilter,
} from '../model/facility';
import { pageCount, searchErrorText } from '../model/search';
import { Pager } from './SearchForm';
import styles from './reference-search.module.css';

const opts = (list: readonly CodeOption[]) => list.map((o) => ({ value: o.code, label: o.label }));
const SIDO = opts(HIRA_SIDO);
const KINDS = opts(HIRA_HOSPITAL_KINDS);
const DEPTS = opts(HIRA_DEPARTMENTS);

type What = 'hospital' | 'pharmacy';
const NOUN: Record<What, string> = { hospital: '병원', pharmacy: '약국' };

/** 병원·약국 찾기 본문(검색 조건 + 결과). 병원만 종별·진료과목을 고른다 */
export function FacilitySearch({ what }: { what: What }) {
  const [draft, setDraft] = useState<FacilityFilter>(EMPTY_FILTER);
  const [filter, setFilter] = useState<FacilityFilter | null>(null);
  const [p, setP] = useState(1);
  const args = filter ? toArgs(filter, p) : skipToken;
  const hospitals = useSearchHospitalsQuery(what === 'hospital' ? args : skipToken);
  const pharmacies = useSearchPharmaciesQuery(what === 'pharmacy' ? args : skipToken);
  const res = what === 'hospital' ? hospitals : pharmacies;
  const noun = NOUN[what];

  const set = (k: keyof FacilityFilter) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isNarrowed(draft)) return;
    const next = { ...draft };
    // 같은 조건·같은 쪽을 다시 찾으면 상태가 그대로라 새 요청이 없다(실패 뒤 다시 찾기) → 직접 다시 부른다
    if (filter && p === 1 && JSON.stringify(next) === JSON.stringify(filter)) void res.refetch();
    else {
      setFilter(next);
      setP(1);
    }
  };

  return (
    <>
      <Panel as="div">
        <form className={styles.facilityForm} onSubmit={submit} role="search" aria-label={`${noun} 찾기 조건`}>
          <TextField
            label={`${noun} 이름`}
            placeholder={what === 'hospital' ? '서울의료원' : '온누리약국'}
            maxLength={50}
            value={draft.name}
            onChange={(e) => set('name')(e.target.value)}
          />
          <Select label="시도" placeholder="전체" options={SIDO} value={draft.sido} onValueChange={set('sido')} />
          <TextField
            label="읍면동"
            placeholder="신내동"
            maxLength={30}
            value={draft.emdong}
            onChange={(e) => set('emdong')(e.target.value)}
          />
          {what === 'hospital' ? (
            <>
              <Select label="종별" placeholder="전체" options={KINDS} value={draft.kind} onValueChange={set('kind')} />
              <Select
                label="진료과목"
                placeholder="전체"
                options={DEPTS}
                value={draft.dept}
                onValueChange={set('dept')}
              />
            </>
          ) : null}
          <Button type="submit" disabled={!isNarrowed(draft)}>
            찾기
          </Button>
        </form>
        <p className={page.note}>이름·시도·읍면동 중 하나는 넣어 주세요.</p>
      </Panel>
      {!filter ? null : res.isError ? (
        <Notice role="alert" tone="danger">
          {searchErrorText(res.error)}
        </Notice>
      ) : !res.currentData ? (
        <p role="status" className={page.note}>
          찾는 중…
        </p>
      ) : res.currentData.items.length === 0 ? (
        <Notice>조건에 맞는 {noun}이 없습니다. 이름을 줄이거나 지역을 넓혀 보세요.</Notice>
      ) : (
        <Panel title={`검색 결과 ${res.currentData.total.toLocaleString('ko-KR')}곳`} aria-label="검색 결과">
          <ul className={page.list}>
            {res.currentData.items.map((f) => {
              const tel = telHref(f.phone);
              const home = homepageHref(f.homepage);
              const opened = openedText(f.openedOn);
              return (
                <li key={f.id} className={styles.facility}>
                  <div className={styles.facilityHead}>
                    <span className={styles.drugName}>{f.name}</span>
                    {f.kind ? <Badge>{f.kind}</Badge> : null}
                  </div>
                  <dl className={styles.facilityBody}>
                    {f.address ? (
                      <div>
                        <dt>주소</dt>
                        <dd>
                          {f.address}
                          {f.postNo ? ` (${f.postNo})` : ''}
                        </dd>
                      </div>
                    ) : null}
                    {f.phone ? (
                      <div>
                        <dt>전화</dt>
                        <dd>{tel ? <a href={tel}>{f.phone}</a> : f.phone}</dd>
                      </div>
                    ) : null}
                    {home ? (
                      <div>
                        <dt>홈페이지</dt>
                        <dd>
                          <a href={home} target="_blank" rel="noopener noreferrer">
                            {f.homepage}
                          </a>
                        </dd>
                      </div>
                    ) : null}
                    {f.doctors !== null ? (
                      <div>
                        <dt>의사 수</dt>
                        <dd>{f.doctors.toLocaleString('ko-KR')}명</dd>
                      </div>
                    ) : null}
                    {opened ? (
                      <div>
                        <dt>개설일</dt>
                        <dd>{opened}</dd>
                      </div>
                    ) : null}
                  </dl>
                </li>
              );
            })}
          </ul>
          <Pager page={p} pages={pageCount(res.currentData.total)} onPage={setP} />
          <p className={page.note}>출처: 건강보험심사평가원 {noun}정보서비스(공공데이터포털)</p>
        </Panel>
      )}
    </>
  );
}
