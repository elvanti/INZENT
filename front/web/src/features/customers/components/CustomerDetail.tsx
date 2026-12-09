import { useEffect, useState, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate } from 'react-router';
import { DRIVING_TYPE_LABELS, maskPhone } from '@inzent/shared';
import {
  Badge,
  Button,
  Dialog,
  MaskedText,
  Notice,
  PageHeader,
  Panel,
  SensitiveField,
  Textarea,
  useToast,
} from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { errorOf } from '../../../platform/api/errors';
import { useDeleteCustomerMutation, useGetCustomerQuery, useGetFeaturesQuery, useUpdateCustomerMutation } from '../api';
import { readSensitive, writeSensitive, type SensitiveValues } from '../flows';
import type { CustomerDetail as CustomerDetailData } from '../model/types';
import { AccountsPanel } from './AccountsPanel';
import { fieldsWithRrn } from './CustomerForm';
import { ConsentState } from './ConsentState';
import { CustomerClaimsPanel, PoliciesPanel, RelationsPanel } from './RecordPanels';

/**
 * 고객 상세 아래 탭 묶음을 그리는 함수. 탭 내용(가입내역·미청구·고지의무)은 다른 feature 라
 * app 이 조합해 넘긴다(그 feature 들이 customers 를 가져다 써서, 여기서 가져오면 순환이 된다).
 * policies: 이 feature 의 손 입력 증권 목록(테두리 없이) — [가입내역] 탭의 [보험 내역] 구역 안에 둔다.
 * claims·relations: [청구 이력]·[관계] 탭 내용.
 */
/** 특정 탭을 열며 고객 상세로 올 때 넘기는 주소 상태. 탭 묶음이 받아 그 자리까지 화면을 내린다 */
export const TO_TABS = { toTabs: true } as const;

export type CustomerTabsRender = (
  customerId: string,
  slots: { policies: ReactNode; claims: ReactNode; relations: ReactNode },
) => ReactNode;
/** 머리줄 [수정] 옆에 붙는 다른 feature 의 버튼(예: 미청구 조회 [링크 만들기]). app 이 조합해 넘긴다 */
export type CustomerActionsRender = (customerId: string) => ReactNode;

/** 고객 상세. 민감 정보 열람·저장 전 재인증은 security 공개 면의 useStepUp을 직접 쓴다 */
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
  const [deleteCustomer] = useDeleteCustomerMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!detail.data && !detail.isError) return <p role="status">불러오는 중…</p>;
  if (detail.isError)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(detail.error).message}
      </Notice>
    );
  const c = detail.data!;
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

  return (
    <>
      <p>
        <Link to="/customers">← 고객 목록</Link>
      </p>
      <PageHeader
        title={c.name}
        // 미청구·바인더 속지는 아래 탭에 있다
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate(`/customers/${c.id}/edit`)}>
              수정
            </Button>
            {renderActions?.(c.id)}
          </>
        }
      />
      <div className={page.stack}>
        <Panel aria-label="기본 정보">
          <dl className={page.dl}>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v ?? '—'}</dd>
              </div>
            ))}
            <div>
              <dt>개인정보 동의</dt>
              <dd>
                <ConsentState customerId={c.id} />
              </dd>
            </div>
          </dl>
          {/* key: 고객을 옮기면 열어 둔·입력 중인 평문을 버린다 */}
          <SensitivePanel key={c.id} customer={c} />
          <AccountsPanel key={`acc-${c.id}`} customerId={c.id} ownerUserId={c.ownerUserId} />
        </Panel>
        {renderTabs ? (
          renderTabs(c.id, { policies, claims, relations })
        ) : (
          <>
            {policies}
            {claims}
            {relations}
          </>
        )}
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          고객 삭제
        </Button>
      </div>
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
    </>
  );
}

/** 진료 메모(항상)·주민번호 전체(조직이 저장을 켠 경우, N1)를 이 기기에서 암호화·복호화 */
function SensitivePanel({ customer }: { customer: CustomerDetailData }) {
  const ensureStepUp = useStepUp();
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const features = useGetFeaturesQuery();
  const [updateCustomer] = useUpdateCustomerMutation();
  const rrnEnabled = features.data?.features.customer_rrn_storage === true;
  const [values, setValues] = useState<SensitiveValues | null>(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [rrn, setRrn] = useState('');
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // 화면을 떠나면 평문을 버린다
  useEffect(() => () => setValues(null), []);
  const ready = Boolean(sec?.totpEnabled && sec.sessionDeviceId);

  const open = async () => {
    setError(null);
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try {
      setValues(await dispatch(readSensitive(customer.id)));
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  // 보낼 항목만 정한다. 입력도 없고 열어 본 기존 메모도 없으면 메모는 보내지 않는다(빈 값이 기존 메모를 덮거나 재입력 표시를 닫지 않게)
  const writeNote = Boolean(note || values?.medicalNote);
  const writeRrn = rrnEnabled && rrn.length === 13;
  const canSave = (writeNote || writeRrn) && !(rrnEnabled && rrn.length > 0 && !writeRrn);
  const save = async () => {
    setBusy(true);
    setError(null);
    const rrnText = `${rrn.slice(0, 6)}-${rrn.slice(6)}`;
    try {
      // 암호문만 보내면 서버는 앞 6자리·뒤 첫 숫자를 몰라 생년월일·성별이 비고 비대면 서명 링크를 못 만든다 — 수정 화면처럼 먼저 저장
      const version = writeRrn
        ? (
            await updateCustomer({
              id: customer.id,
              body: { version: customer.version, fields: fieldsWithRrn(customer, rrn) },
            }).unwrap()
          ).version
        : customer.version;
      await dispatch(
        writeSensitive(customer.id, customer.ownerUserId, version, {
          ...(writeNote ? { medicalNote: note } : {}),
          ...(writeRrn ? { rrn: rrnText } : {}),
        }),
      );
      // 열어 보지 않고 저장했으면 나머지 값은 모르므로 다시 '보기' 전 상태로 둔다
      setValues((v) => v && { medicalNote: writeNote ? note : v.medicalNote, rrn: writeRrn ? rrnText : v.rrn });
      setEditing(false);
      setRrn('');
      setNote('');
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // [기본 정보] 안에 들어간다
    <Panel plain headingLevel={3} title="진료 메모 (암호화)" actions={<Badge tone="info">이 기기에서만 열림</Badge>}>
      {rrnEnabled && !customer.rrnStored && !editing ? (
        <Notice tone="warning">
          주민번호 13자리가 저장돼 있지 않습니다. 보험사 원본 청구서에는 뒷자리까지 전부 필요합니다.{' '}
          {ready ? (
            <Button variant="secondary" onClick={() => (setNote(values?.medicalNote ?? ''), setEditing(true))}>
              주민번호 13자리 입력
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {!ready ? (
        <Notice tone="warning">
          열람하려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : editing ? (
        <>
          <Textarea label="진료 메모" maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
          {rrnEnabled ? (
            <SensitiveField
              kind="rrn"
              label="주민등록번호 전체(선택)"
              value={rrn}
              onChange={setRrn}
              help="입력하면 암호화해 저장합니다"
            />
          ) : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => (setEditing(false), setRrn(''), setNote(''))}>
              취소
            </Button>
            <Button loading={busy} onClick={() => void save()} disabled={!canSave}>
              암호화해 저장
            </Button>
          </div>
        </>
      ) : values ? (
        <>
          <span id="note-label" className={page.label}>
            진료 메모
          </span>
          <MaskedText multiline labelledBy="note-label">
            {values.medicalNote ?? '(비어 있음)'}
          </MaskedText>
          {values.rrn ? (
            <p className={page.muted}>
              주민등록번호: <MaskedText>{values.rrn}</MaskedText>
            </p>
          ) : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setValues(null)}>
              가리기
            </Button>
            <Button onClick={() => (setNote(values.medicalNote ?? ''), setEditing(true))}>수정</Button>
          </div>
        </>
      ) : (
        <div className={page.pager}>
          <Button loading={busy} onClick={() => void open()}>
            보기
          </Button>
          <Button variant="secondary" onClick={() => (setNote(''), setEditing(true))}>
            새로 쓰기
          </Button>
        </div>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
