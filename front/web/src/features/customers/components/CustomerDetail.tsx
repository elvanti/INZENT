import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { DRIVING_TYPE_LABELS, maskPhone } from '@yuzu/shared';
import { Avatar, Button, Dialog, Notice, Panel, PencilIcon, Tabs, Textarea, useToast } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { errorOf } from '../../../platform/api/errors';
import { useDeleteCustomerMutation, useGetCustomerQuery, usePutCustomerMedicalNoteMutation } from '../api';
import { migrateLegacyMedicalNote } from '../flows';
import type { CustomerDetail as CustomerDetailData } from '../model/types';
import { useCustomerAccounts } from './AccountsPanel';
import { NearbyLinks } from './NearbyLinks';
import { ConsentState } from './ConsentState';
import { CustomerClaimsPanel, PoliciesPanel, RelationsPanel } from './RecordPanels';
import styles from './customers.module.css';

/** 특정 탭을 열며 고객 상세로 올 때 넘기는 주소 상태. 탭 묶음이 받아 그 자리까지 화면을 내린다 */
export const TO_TABS = { toTabs: true } as const;

/**
 * 고객 상세는 시안 08(고객 상세-01)대로 세 화면으로 나눈다: 조회 결과 / 상담·청구 이력 / 기본 정보(?view=).
 * 예전 주소의 ?tab= 은 그 탭이 든 화면으로 연다(청구·상담 → 이력, 관계 → 기본 정보, 나머지 → 조회 결과).
 */
export type CustomerView = 'results' | 'history' | 'info';
const VIEWS: readonly CustomerView[] = ['results', 'history', 'info'];
const TAB_VIEW: Record<string, CustomerView> = { claims: 'history', consultations: 'history', relations: 'info' };
export function viewOf(params: URLSearchParams): CustomerView {
  const v = params.get('view');
  if (VIEWS.includes(v as CustomerView)) return v as CustomerView;
  return TAB_VIEW[params.get('tab') ?? ''] ?? 'results';
}

/**
 * 조회 결과·이력 화면 내용을 그리는 함수. 내용(가입내역·미청구·고지의무·보장분석·상담)은 다른 feature 라
 * app 이 조합해 넘긴다(그 feature 들이 customers 를 가져다 써서, 여기서 가져오면 순환이 된다).
 * policies: 이 feature 의 손 입력 증권 목록(테두리 없이) — [가입내역] 탭의 [보험 내역] 구역 안에 둔다.
 * claims: 이 고객의 청구 이력 구역(이력 화면).
 */
export type CustomerTabsRender = (
  customerId: string,
  view: Exclude<CustomerView, 'info'>,
  slots: { policies: ReactNode; claims: ReactNode },
) => ReactNode;
/** 머리줄 오른쪽(화면 나누기 옆)에 붙는 다른 feature 의 버튼(예: [조회 링크 다시 보내기]). app 이 조합해 넘긴다 */
export type CustomerActionsRender = (customerId: string) => ReactNode;

/** 고객 상세 */
export function CustomerDetail({
  id,
  renderTabs,
  renderActions,
}: {
  id: string;
  renderTabs?: CustomerTabsRender;
  renderActions?: CustomerActionsRender;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const detail = useGetCustomerQuery({ id });
  const accounts = useCustomerAccounts(id);
  const [deleteCustomer] = useDeleteCustomerMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const view = viewOf(params);
  const chooseView = (v: CustomerView) =>
    setParams(
      (p) => {
        p.set('view', v);
        p.delete('tab');
        p.delete('open');
        return p;
      },
      { replace: true },
    );

  // 관계 링크로 다른 고객에 가도 이 부품이 남는다. data 는 이전 고객 것이 남아 계좌(새 id)와 어긋나므로 currentData 만 쓴다
  if (!detail.currentData && !detail.isError) return <p role="status">불러오는 중…</p>;
  if (detail.isError)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(detail.error).message}
      </Notice>
    );
  const c = detail.currentData!;
  const remove = async () => {
    setBusy(true);
    try {
      await deleteCustomer({ id: c.id }).unwrap();
      toast.show({ tone: 'success', title: '고객을 삭제했습니다.' }); // 고객 실명은 토스트에 넣지 않는다
      navigate('/customers', { replace: true });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };
  const policies = (
    <PoliciesPanel key={`policies-${c.id}`} customerId={c.id} ownerUserId={c.ownerUserId} bare={Boolean(renderTabs)} />
  );
  const claims = <CustomerClaimsPanel customerId={c.id} />;
  const relations = <RelationsPanel customerId={c.id} />;
  const rows: [string, string | null][] = [
    ['주민번호', c.rrnMasked || null],
    ['생년월일', c.birthDate],
    ['성별', c.gender === 'M' ? '남' : c.gender === 'F' ? '여' : null],
    ['전화번호', c.phone ? maskPhone(c.phone) : null],
    ['직업', c.jobText],
    ['직장명', c.workplaceName],
    ['주소', [c.homeAddress, c.homeAddressDetail].filter(Boolean).join(' ') || null],
    [
      '운전',
      c.drivingType ? DRIVING_TYPE_LABELS[c.drivingType] : c.isDriver === null ? null : c.isDriver ? '함' : '안 함',
    ],
    ['메모', c.memo],
  ];

  const meta = [c.birthDate?.replaceAll('-', '.'), c.phone ? maskPhone(c.phone) : null, c.jobText].filter(
    (x): x is string => Boolean(x),
  );
  const info = (
    <div className={page.stack}>
      <Panel
        title="기본 정보"
        actions={
          <Button variant="outline" icon={<PencilIcon />} onClick={() => navigate(`/customers/${c.id}/edit`)}>
            수정
          </Button>
        }
      >
        <dl className={page.dl}>
          {rows.map(([k, v]) => (
            <Fragment key={k}>
              <div>
                <dt>{k}</dt>
                <dd>
                  {v ?? '—'}
                  {k === '주소' ? <NearbyLinks address={c.homeAddress} /> : null}
                </dd>
              </div>
              {/* 계좌는 주소 바로 아래(평문, 바로 복사·수정) */}
              {k === '주소' ? accounts.row : null}
            </Fragment>
          ))}
          <div>
            <dt>개인정보 동의</dt>
            <dd>
              <ConsentState customerId={c.id} />
            </dd>
          </div>
        </dl>
        {/* key: 고객을 옮기면 입력 중인 값을 버린다 */}
        {accounts.form}
        <MedicalNotePanel key={c.id} customer={c} />
      </Panel>
      {relations}
      <div>
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          고객 삭제
        </Button>
      </div>
    </div>
  );

  return (
    // 시안 08 고객 상세-01: 한 줄에 왼쪽 머리(얼굴·이름·동의·한 줄 요약), 오른쪽 화면 나누기와 [조회 링크 다시 보내기]. [수정]은 기본 정보 화면에
    <div className={styles.screen} data-control-look="soft">
      <Tabs
        variant="segmented"
        aria-label="고객 화면"
        value={view}
        onValueChange={chooseView}
        start={
          <div className={styles.detailHead} data-slot="page-header">
            <Avatar name={c.name} size="lg" />
            <div className={styles.detailTitle}>
              <h1 className={styles.detailName}>{c.name}</h1>
              <ConsentState customerId={c.id} compact />
              {meta.length ? (
                <p className={styles.detailMeta}>
                  {meta.map((m, i) => (
                    <Fragment key={m}>
                      {i ? <span aria-hidden="true"> · </span> : null}
                      <span>{m}</span>
                    </Fragment>
                  ))}
                </p>
              ) : null}
            </div>
          </div>
        }
        end={renderActions ? <div className={styles.detailActions}>{renderActions(c.id)}</div> : undefined}
        items={[
          {
            value: 'results',
            label: '조회 결과',
            content: renderTabs ? renderTabs(c.id, 'results', { policies, claims }) : policies,
          },
          {
            value: 'history',
            label: '상담·청구 이력',
            content: renderTabs ? renderTabs(c.id, 'history', { policies, claims }) : claims,
          },
          { value: 'info', label: '기본 정보', content: info },
        ]}
      />
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="고객을 삭제할까요?"
        description="목록에서 사라지며, 연결된 청구는 그대로 남습니다."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              취소
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void remove()}>
              삭제
            </Button>
          </>
        }
      />
    </div>
  );
}

/**
 * 진료 메모(평문, 0054 — 2026-12-10 사용자 결정). 고객 정보와 같이 받아 바로 보이고 바로 고친다.
 * 예전에 기기 키로 암호화해 둔 메모가 남아 있으면, 키가 있는 기기에서 이 화면을 열 때 이 기기에서 풀어 평문 칸으로 옮긴다.
 */
function MedicalNotePanel({ customer }: { customer: CustomerDetailData }) {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const [putNote] = usePutCustomerMedicalNoteMutation();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [migrateError, setMigrateError] = useState<ReactNode>(null);
  /** 한 번 연 화면에서 옮기기는 한 번만 시도한다(실패하면 [다시 시도]) */
  const tried = useRef(false);
  const ready = Boolean(sec?.sessionDeviceId);
  const legacy = customer.medicalNoteLegacy;

  const migrate = () => {
    setMigrating(true);
    setMigrateError(null);
    dispatch(migrateLegacyMedicalNote(customer.id, customer.version)).then(
      () => setMigrating(false),
      (e: unknown) => (setMigrating(false), setMigrateError(operationError(e))),
    );
  };
  useEffect(() => {
    if (!legacy || !ready || tried.current) return;
    tried.current = true;
    migrate();
    // migrate 는 지금 고객(id·version)으로 한 번만 돈다
  }, [legacy, ready]);

  const edit = () => (setNote(customer.medicalNote ?? ''), setEditing(true));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await putNote({ id: customer.id, body: { version: customer.version, medicalNote: note || null } }).unwrap();
      setEditing(false);
      setNote('');
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // [기본 정보] 안에 들어간다
    <Panel plain headingLevel={3} title="진료 메모">
      {legacy && migrateError ? (
        <Notice role="alert" tone="danger">
          예전에 암호화해 둔 진료 메모를 옮기지 못했습니다. {migrateError}{' '}
          <Button variant="secondary" onClick={migrate} loading={migrating}>
            다시 시도
          </Button>
        </Notice>
      ) : legacy && !ready ? (
        <Notice tone="warning">
          예전에 이 기기 키로 암호화해 둔 진료 메모가 있습니다. 키를 등록한 기기에서 이 화면을 열면 일반 메모로 옮겨져
          보입니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : null}
      {editing ? (
        <>
          {legacy ? <Notice tone="warning">지금 저장하면 아직 옮기지 못한 예전 진료 메모는 지워집니다.</Notice> : null}
          <Textarea label="진료 메모" maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => (setEditing(false), setNote(''))}>
              취소
            </Button>
            <Button loading={busy} onClick={() => void save()}>
              저장
            </Button>
          </div>
        </>
      ) : (
        <>
          {legacy && migrating ? (
            <p role="status" className={page.muted}>
              예전 진료 메모를 옮기는 중…
            </p>
          ) : (
            <p className={styles.noteText}>{customer.medicalNote || '—'}</p>
          )}
          <div className={page.pager}>
            <Button variant="secondary" onClick={edit} disabled={migrating}>
              수정
            </Button>
          </div>
        </>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
