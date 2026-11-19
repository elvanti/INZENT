import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { maskPhone } from '@bozone/shared';
import { Badge, Button, Dialog, MaskedText, Notice, SensitiveField, Textarea, useToast } from '@bozone/ui';
import { customersApi, type CustomerDetail } from '../features/customers/api';
import { readSensitive, writeSensitive, type SensitiveValues } from '../features/customers/sensitive';
import { ConsentsPanel, CustomerClaimsPanel, PoliciesPanel, RelationsPanel } from '../features/customers/RecordPanels';
import { useStepUp } from '../features/security/StepUp';
import { apiErrorOf } from '../platform/api';
import { useSessionStore } from '../state/session';
import styles from './Page.module.css';

export function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const detail = useQuery({ queryKey: ['customer', id], queryFn: () => customersApi.get(id!) });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  if (detail.isPending) return <p role="status">불러오는 중…</p>;
  if (detail.isError)
    return (
      <Notice role="alert" tone="danger">
        {apiErrorOf(detail.error).message}
      </Notice>
    );
  const c = detail.data;
  const remove = async () => {
    setBusy(true);
    try {
      await customersApi.remove(c.id);
      await qc.invalidateQueries({ queryKey: ['customers'] });
      toast.show({ tone: 'success', title: '고객을 삭제했습니다.' }); // 고객 실명은 토스트에 넣지 않는다
      navigate('/customers', { replace: true });
    } catch (e) {
      toast.show({ tone: 'danger', title: apiErrorOf(e).message });
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };
  const rows: [string, string | null][] = [
    ['주민번호', c.rrnMasked || null],
    ['생년월일', c.birthDate],
    ['성별', c.gender === 'M' ? '남' : c.gender === 'F' ? '여' : null],
    ['전화번호', c.phone ? maskPhone(c.phone) : null],
    ['직업', c.jobText],
    ['직장명', c.workplaceName],
    ['주소', [c.homeAddress, c.homeAddressDetail].filter(Boolean).join(' ') || null],
    ['운전', c.isDriver === null ? null : c.isDriver ? '함' : '안 함'],
    ['메모', c.memo],
  ];

  return (
    <>
      <p>
        <Link to="/customers">← 고객 목록</Link>
      </p>
      <div className={styles.titleRow}>
        <h1 className={styles.title}>{c.name}</h1>
        <Button variant="secondary" onClick={() => navigate(`/customers/${c.id}/edit`)}>
          수정
        </Button>
      </div>
      <div className={styles.stack}>
        <section className={styles.panel} aria-label="기본 정보">
          <dl className={styles.dl}>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
        <SensitivePanel customer={c} />
        <ConsentsPanel customerId={c.id} ownerUserId={c.ownerUserId} />
        <CustomerClaimsPanel customerId={c.id} />
        <PoliciesPanel customerId={c.id} />
        <RelationsPanel customerId={c.id} />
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
function SensitivePanel({ customer }: { customer: CustomerDetail }) {
  const qc = useQueryClient();
  const ensureStepUp = useStepUp();
  const sec = useSessionStore((s) => s.me?.security);
  const features = useQuery({ queryKey: ['features'], queryFn: () => customersApi.features(), staleTime: 60_000 });
  const rrnEnabled = features.data?.features.customer_rrn_storage === true;
  const [values, setValues] = useState<SensitiveValues | null>(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [rrn, setRrn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 화면을 떠나면 평문을 버린다
  useEffect(() => () => setValues(null), []);
  const ready = Boolean(sec?.totpEnabled && sec.sessionDeviceId);

  const open = async () => {
    setError(null);
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try {
      setValues(await readSensitive(customer.id));
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : apiErrorOf(e).message);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await writeSensitive(customer.id, customer.ownerUserId, customer.version, {
        medicalNote: note,
        ...(rrnEnabled && rrn ? { rrn: `${rrn.slice(0, 6)}-${rrn.slice(6)}` } : {}),
      });
      await qc.invalidateQueries({ queryKey: ['customer', customer.id] });
      setValues({
        medicalNote: note,
        rrn: rrnEnabled && rrn ? `${rrn.slice(0, 6)}-${rrn.slice(6)}` : (values?.rrn ?? null),
      });
      setEditing(false);
      setRrn('');
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : apiErrorOf(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="sens-h">
      <div className={styles.panelHead}>
        <h2 id="sens-h" className={styles.subtitle}>
          진료 메모 (암호화)
        </h2>
        <Badge tone="info">이 기기에서만 열림</Badge>
      </div>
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
          <div className={styles.pager}>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              취소
            </Button>
            <Button
              loading={busy}
              onClick={() => void save()}
              disabled={rrnEnabled && rrn.length > 0 && rrn.length !== 13}
            >
              암호화해 저장
            </Button>
          </div>
        </>
      ) : values ? (
        <>
          <span id="note-label" className={styles.label}>
            진료 메모
          </span>
          <MaskedText multiline labelledBy="note-label">
            {values.medicalNote ?? '(비어 있음)'}
          </MaskedText>
          {values.rrn ? (
            <p className={styles.muted}>
              주민등록번호: <MaskedText>{values.rrn}</MaskedText>
            </p>
          ) : null}
          <div className={styles.pager}>
            <Button variant="secondary" onClick={() => setValues(null)}>
              가리기
            </Button>
            <Button onClick={() => (setNote(values.medicalNote ?? ''), setEditing(true))}>수정</Button>
          </div>
        </>
      ) : (
        <div className={styles.pager}>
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
    </section>
  );
}
