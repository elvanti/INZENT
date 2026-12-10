import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { evaluateDisclosure, type BasicVisit, type DisclosureReport } from '@inzent/shared';
import { generatedApi } from '../../platform/api/generated';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useGetCustomerQuery } from '../customers';
import { useStepUp } from '../security';
import { loadLinkHira, type LinkHira } from '../unclaimed';
import { Button, DatePicker, Field, InlineNotice, PageHeader, Panel, TextField, ToggleBadgeGroup } from '@inzent/ui';
import control from '@inzent/ui/styles/control.module.css';
import page from '@inzent/ui/styles/page.module.css';
import { DisclosureReportView } from './components/DisclosureReportView';
import styles from './components/disclosure.module.css';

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

// 고객 고르기: 고객 feature 엔드포인트를 생성 훅으로 직접 쓴다(claims 와 같은 방식)
const { useListCustomersQuery } = generatedApi;
/** 고객 링크 조회(미청구 보험금 찾기에서 고객이 보낸 심평원 자료) 불러오기 상태 */
type LinkState = null | { kind: 'loading' } | { kind: 'error'; message: string } | LinkHira;
const LINK_NOTE: Partial<Record<NonNullable<LinkState>['kind'], string>> = {
  loading: '고객 링크 조회 결과를 이 기기에서 여는 중입니다.',
  none: '이 고객이 링크로 제출한 조회 결과가 없습니다. 고객 상세에서 조회 링크를 보내 주세요.',
  old: '이 고객의 조회 결과는 예전 형식(3년, 처방 없음)이라 고지의무에 쓸 수 없습니다. 고객 링크로 다시 조회해 주세요.',
};

/**
 * 고지의무 판정 화면(UX-33). 고객 링크 조회 결과(심평원 5년)로 판정하거나 진료 내역을 직접 입력해 판정한다.
 * 심평원 PDF 올리기는 없앴다(2026-12-09 사용자 결정: 고객 링크 인증으로만). 직접 입력은 이 브라우저 메모리에서만 다룬다.
 */
export function DisclosurePage() {
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [customerQ, setCustomerQ] = useState('');
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [link, setLink] = useState<LinkState>(null);
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const found = useListCustomersQuery(
    { q: customerQ, sort: 'name', limit: 5, offset: 0 },
    { skip: customerQ.trim().length === 0 },
  );
  const [manualReport, setReport] = useState<DisclosureReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const valid = useMemo(() => rows.filter((r) => r.date), [rows]);
  // 링크 조회 결과: 기준일을 비우면 조회한 날(출력일이 없다)
  const linkResult = useMemo(() => {
    if (link?.kind !== 'ok') return null;
    try {
      return { report: evaluateDisclosure(link.history, { referenceDate: referenceDate ?? link.range.to }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '판정에 실패했습니다.' };
    }
  }, [link, referenceDate]);
  const auto = linkResult;
  const report = auto ? (auto.report ?? null) : manualReport;
  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  // 고객을 고르거나 지울 때마다 올린다. 늦게 끝난 링크 응답이 다른 고객 화면에 붙지 않게
  const customerGen = useRef(0);
  /** ?customer= 로 미리 고르기를 끝냈거나 사용자가 직접 고객을 다뤘다 */
  const presetDone = useRef(false);
  const pickCustomer = (c: { id: string; name: string }) => {
    presetDone.current = true; // 사용자가 직접 골랐으면 늦게 온 ?customer= 응답을 적용하지 않는다
    setCustomer({ id: c.id, name: c.name });
    setLink(null);
    setCustomerQ('');
    customerGen.current += 1;
  };
  const clearCustomer = (q: string) => {
    presetDone.current = true; // 검색을 시작했으면 미리 고른 고객으로 바꾸지 않는다
    setCustomerQ(q);
    if (!customer) return;
    setCustomer(null);
    setLink(null);
    customerGen.current += 1;
  };

  /** 고객 링크 조회 결과로 보기. 늦게 끝난 응답이 다른 고객 화면에 붙지 않게 세대를 본다 */
  const openLink = async (customerId: string) => {
    const gen = customerGen.current;
    setLink({ kind: 'loading' });
    // 이전 직접 입력 판정이 링크 결과(없음·예전 형식·오류) 아래에 남지 않게 지운다. 입력 행은 그대로
    setReport(null);
    try {
      // 제출본 키는 최근 2단계 인증을 요구한다(mfa_required) → 본인 확인 뒤 한 번만 다시 연다
      const r = await dispatch(loadLinkHira(customerId)).catch(async (e: unknown) => {
        if (errorOf(e).code !== 'mfa_required' || !(await ensureStepUp({ force: true }))) throw e;
        return dispatch(loadLinkHira(customerId));
      });
      if (gen === customerGen.current) setLink(r);
    } catch (e) {
      if (gen === customerGen.current) setLink({ kind: 'error', message: errorOf(e).message });
    }
  };

  // 미청구 화면의 [고지의무 보기](?customer=<id>)로 왔으면 그 고객을 고르고 링크 결과를 바로 연다(한 번만)
  const [params] = useSearchParams();
  const fromLink = params.get('customer');
  const preset = useGetCustomerQuery({ id: fromLink ?? '' }, { skip: !fromLink });
  useEffect(() => {
    const c = preset.data;
    if (!c || presetDone.current) return;
    pickCustomer(c);
    void openLink(c.id);
  }, [preset.data]); // 처음 한 번만(presetDone)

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
    <div className={page.stack}>
      <PageHeader title="고지의무 판정" description="진료 내역으로 표준체·간편체 알릴의무 항목을 판정합니다." />
      <InlineNotice tone="warning">
        참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다. 직접 입력한 진료 정보는 이 기기에서만
        쓰고 저장·전송하지 않습니다.
      </InlineNotice>
      <Panel as="div" title="고객 링크 조회 결과">
        <p className={page.note}>
          고객이 링크로 인증해 보낸 심평원 진료정보(5년)로 판정합니다. 고객을 고르세요. 고객 없이 아래에 직접 입력할
          수도 있습니다.
        </p>
        <div className={page.group}>
          <TextField
            id="disc-cust"
            label="고객"
            autoComplete="off"
            placeholder="고객 이름"
            value={customerQ || customer?.name || ''}
            onChange={(e) => clearCustomer(e.target.value)}
          />
          {found.data && customerQ ? (
            <ul className={styles.plainList} aria-label="고객 검색 결과">
              {found.data.items.map((c) => (
                <li key={c.id}>
                  <Button variant="secondary" onClick={() => pickCustomer(c)}>
                    {c.name} {c.rrnMasked ? `· ${c.rrnMasked.slice(0, 6)}` : ''}
                  </Button>
                </li>
              ))}
              {found.data.items.length === 0 ? <li className={page.note}>일치하는 고객이 없습니다.</li> : null}
            </ul>
          ) : null}
          {customer && link?.kind !== 'ok' ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                disabled={link?.kind === 'loading'}
                onClick={() => void openLink(customer.id)}
              >
                고객 링크 조회 결과로 보기
              </Button>
            </div>
          ) : null}
          {link && LINK_NOTE[link.kind] ? <p className={page.note}>{LINK_NOTE[link.kind]}</p> : null}
          {link?.kind === 'error' ? <InlineNotice tone="danger">{link.message}</InlineNotice> : null}
          {link?.kind === 'ok' ? (
            <p className={page.note}>
              고객이 링크로 보낸 심평원 자료({link.range.from} ~ {link.range.to})로 아래에 판정했습니다.
            </p>
          ) : null}
        </div>
      </Panel>
      <Panel as="div" title={auto ? '기준일' : '직접 입력'}>
        <Field label={`기준일(가입일)${auto ? ' — 비우면 조회한 날' : ''}`} controlId="disc-ref">
          {() => <DatePicker id="disc-ref" aria-label="기준일" value={referenceDate} onChange={setReferenceDate} />}
        </Field>
        {/* 링크 결과가 있으면 그 기록으로만 판정한다(직접 입력과 섞지 않음) */}
        {(auto ? [] : rows).map((r, i) => (
          <fieldset key={i} className={styles.visit}>
            <legend className={styles.legend}>진료 {i + 1}</legend>
            <DatePicker aria-label={`진료일 ${i + 1}`} value={r.date} onChange={(v) => patch(i, { date: v })} />
            <input
              className={control.control}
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
            <input
              className={control.control}
              aria-label={`상병코드 ${i + 1}`}
              placeholder="상병코드(예: I10.9)"
              value={r.kcd}
              onChange={(e) => patch(i, { kcd: e.target.value })}
            />
            <input
              className={control.control}
              aria-label={`상병명 ${i + 1}`}
              placeholder="상병명"
              value={r.name}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
            <div className={styles.actions}>
              <input
                className={control.control}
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
        <div className={styles.actions}>
          {auto ? null : (
            <Button variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
              진료 추가
            </Button>
          )}
          {auto ? null : <Button onClick={run}>판정</Button>}
        </div>
        {(auto ? auto.error : error) ? <InlineNotice tone="danger">{auto ? auto.error : error}</InlineNotice> : null}
      </Panel>

      {report ? <DisclosureReportView report={report} /> : null}
    </div>
  );
}
