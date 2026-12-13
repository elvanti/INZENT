import { useRef, useState, type FormEvent } from 'react';
import { skipToken } from '@reduxjs/toolkit/query';
import { HIRA_DEPARTMENTS, HIRA_HOSPITAL_KINDS, HIRA_SIDO, type CodeOption } from '@inzent/shared';
import { Badge, Button, Notice, Panel, Select, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useSearchHospitalsQuery, useSearchPharmaciesQuery } from '../api';
import { currentPosition, type LocateFailure } from '../browser';
import {
  DEFAULT_RADIUS,
  distanceText,
  EMPTY_FILTER,
  homepageHref,
  isNarrowed,
  locateErrorText,
  NEAR_RADII,
  openedText,
  telHref,
  toArgs,
  type FacilityArea,
  type FacilityFilter,
} from '../model/facility';
import { pageCount, searchErrorText } from '../model/search';
import { DataStatus } from './DataStatus';
import { FacilityBadges, FacilityMore, Subjects, TodayHours } from './FacilityDetails';
import { Pager } from './SearchForm';
import styles from './reference-search.module.css';

const opts = (list: readonly CodeOption[]) => list.map((o) => ({ value: o.code, label: o.label }));
const SIDO = opts(HIRA_SIDO);
const KINDS = opts(HIRA_HOSPITAL_KINDS);
const DEPTS = opts(HIRA_DEPARTMENTS);
const RADII = NEAR_RADII.map((r) => ({ value: String(r), label: r < 1000 ? `${r}m` : `${r / 1000}km` }));

type What = 'hospital' | 'pharmacy';
const HOSPITAL_DATA = ['hospital', 'hospital_dept', 'hira_detail'] as const;
const PHARMACY_DATA = ['pharmacy'] as const;
const NOUN: Record<What, string> = { hospital: '병원', pharmacy: '약국' };

/**
 * 병원·약국 찾기 본문(검색 조건 + 결과). 병원만 종별·진료과목을 고른다.
 * area 가 오면(고객 상세의 [근처 병원·약국]) 그 시도·읍면동을 채워 바로 찾는다.
 */
export function FacilitySearch({ what, area }: { what: What; area?: FacilityArea | null }) {
  const [draft, setDraft] = useState<FacilityFilter>(() =>
    area ? { ...EMPTY_FILTER, sido: area.sido, emdong: area.emdong } : EMPTY_FILTER,
  );
  const [filter, setFilter] = useState<FacilityFilter | null>(() =>
    area ? { ...EMPTY_FILTER, sido: area.sido, emdong: area.emdong } : null,
  );
  const [p, setP] = useState(1);
  const args = filter ? toArgs(filter, p) : skipToken;
  const hospitals = useSearchHospitalsQuery(what === 'hospital' ? args : skipToken);
  const pharmacies = useSearchPharmaciesQuery(what === 'pharmacy' ? args : skipToken);
  const res = what === 'hospital' ? hospitals : pharmacies;
  const noun = NOUN[what];
  // 오늘 진료 상태는 결과를 받은 때 기준(화면을 오래 열어 두면 다시 찾으면 바뀐다)
  const now = new Date(res.fulfilledTimeStamp ?? Date.now());

  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const set = (k: keyof FacilityFilter) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  // 검색할 때마다 올린다. 위치를 기다리는 사이 다른 검색을 했으면 늦게 온 위치로 덮어쓰지 않는다
  const latest = useRef(0);
  const run = (next: FacilityFilter) => {
    latest.current++;
    // 같은 조건·같은 쪽을 다시 찾으면 상태가 그대로라 새 요청이 없다(실패 뒤 다시 찾기) → 직접 다시 부른다
    if (filter && p === 1 && JSON.stringify(next) === JSON.stringify(filter)) void res.refetch();
    else {
      setFilter(next);
      setP(1);
    }
  };
  // [찾기]는 지역·이름 조건으로(내 위치는 뺀다)
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isNarrowed(draft)) run({ ...draft });
  };
  // [내 주변 찾기]는 지금 적어 둔 이름·종별·진료과목에 내 위치를 더한다(시도·읍면동은 위치와 겹쳐 뺀다)
  const searchNear = async () => {
    setLocateError(null);
    setLocating(true);
    const mine = ++latest.current;
    try {
      const at = await currentPosition();
      if (mine !== latest.current) return;
      run({ ...draft, sido: '', emdong: '', near: { ...at, radius } });
    } catch (f) {
      if (mine === latest.current) setLocateError(locateErrorText(f as LocateFailure));
    } finally {
      setLocating(false);
    }
  };
  const near = filter?.near;

  return (
    <>
      <Panel as="div">
        {area ? (
          <Notice>
            {area.label}({area.emdong})로 찾았습니다. 같은 이름의 동이 다른 시군구에도 있으면 함께 나옵니다.
          </Notice>
        ) : null}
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
        <div className={styles.nearRow}>
          <Select
            label="내 주변 반경"
            placeholder="반경"
            options={RADII}
            value={String(radius)}
            onValueChange={(v) => v && setRadius(Number(v))}
          />
          <Button variant="secondary" loading={locating} onClick={() => void searchNear()}>
            내 주변 찾기
          </Button>
        </div>
        <p className={page.note}>
          내 주변 찾기는 브라우저 위치를 씁니다. 위치는 이번 검색에만 쓰고 저장하지 않습니다
          {what === 'hospital' ? '(이름·종별·진료과목은 함께 적용)' : '(이름은 함께 적용)'}.
        </p>
        <DataStatus datasets={what === 'hospital' ? HOSPITAL_DATA : PHARMACY_DATA} />
        {locateError ? (
          <Notice role="alert" tone="warning">
            {locateError}
          </Notice>
        ) : null}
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
        <Notice>
          {near
            ? `내 위치 ${distanceText(near.radius)} 안에 조건에 맞는 ${noun}이 없습니다. 반경을 넓혀 보세요.`
            : `조건에 맞는 ${noun}이 없습니다. 이름을 줄이거나 지역을 넓혀 보세요.`}
        </Notice>
      ) : (
        <Panel
          title={`${near ? `내 위치 ${distanceText(near.radius)} 안 ` : '검색 결과 '}${res.currentData.total.toLocaleString('ko-KR')}곳`}
          aria-label="검색 결과"
        >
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
                    <FacilityBadges f={f} />
                    {near && f.distance !== null ? (
                      <span className={styles.drugCompany}>{distanceText(f.distance)}</span>
                    ) : null}
                  </div>
                  <dl className={styles.facilityBody}>
                    <TodayHours f={f} now={now} />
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
                    <Subjects f={f} />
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
                  <FacilityMore f={f} />
                </li>
              );
            })}
          </ul>
          <Pager page={p} pages={pageCount(res.currentData.total)} onPage={setP} />
          <p className={page.note}>
            출처: 건강보험심사평가원 {noun}정보서비스·의료기관별상세정보서비스(공공데이터포털)
          </p>
        </Panel>
      )}
    </>
  );
}
