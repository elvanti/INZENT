import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CLAIM_ACCIDENT_TYPE_LABELS, resolveScope, rowsText, type ClaimTemplate } from '@yuzu/shared';
import { Panel, useToast } from '@yuzu/ui';
import { errorOf } from '../../../platform/api/errors';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { readClaimSensitiveValues } from '../flows';
import type { Values } from '../model/formState';
import type { ClaimDetail } from '../model/types';
import styles from './ClaimDetail.module.css';

/**
 * 청구 내용(시안 08 청구 상세-03): 칸 3열(연파랑 바탕, 이름 위 · 값 굵게). 민감 항목은 '가려 두었어요'로 두고
 * [보기]를 누르면 이 기기에서 풀어 보인다(담당 설계사 · 2단계 인증). 푼 값은 화면 상태에만 둔다.
 */
export function ContentCard({
  claim: c,
  template,
  partiesText,
  editable,
}: {
  claim: ClaimDetail;
  template: ClaimTemplate | undefined;
  partiesText: string;
  editable: boolean;
}) {
  const dispatch = useAppDispatch();
  const toast = useToast();
  const ensureStepUp = useStepUp();
  const me = useAppSelector((s) => selectSession(s).me);
  const [revealed, setRevealed] = useState<Values | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => new Map((template?.fields ?? []).map((f) => [f.key, f])), [template]);
  // 선택형은 선택지 이름으로(코드값을 그대로 보이지 않는다, 2026-11-26 사용자 지시: 요약은 모두 한글)
  const valueText = (key: string, v: unknown) => {
    const label = (x: unknown) => fields.get(key)?.options?.find((o) => o.value === x)?.label ?? String(x);
    const f = fields.get(key);
    if (f?.type === 'rows') return rowsText(f, v);
    return Array.isArray(v) ? v.map(label).join(', ') : typeof v === 'boolean' ? (v ? '예' : '아니오') : label(v);
  };
  // 민감 항목: 지금 값으로 보이는 칸만(예: 계좌번호는 '직접 기재'일 때만)
  const hidden = useMemo(() => {
    if (!template || !c.hasSensitiveValues) return [];
    const { visible } = resolveScope(template, c.values as Values, { accident_type: c.accidentType });
    return template.fields.filter((f) => f.sensitive && visible.has(f.key));
  }, [template, c.hasSensitiveValues, c.values, c.accidentType]);
  const canReveal = c.ownerUserId === me?.user.id;

  const reveal = async () => {
    if (!template) return;
    if (!(await ensureStepUp()))
      return toast.show({ tone: 'danger', title: '민감 항목을 보려면 2단계 인증이 필요합니다.' });
    setBusy(true);
    try {
      setRevealed(await dispatch(readClaimSensitiveValues(c.id, template)));
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
    }
  };

  const tiles: { key: string; label: string; value: string; secret?: boolean }[] = [
    {
      key: 'accidentType',
      label: '사고 유형',
      value: c.accidentType ? CLAIM_ACCIDENT_TYPE_LABELS[c.accidentType] : '—',
    },
    { key: 'accidentDate', label: '사고일', value: c.accidentDate ? c.accidentDate.replaceAll('-', '.') : '—' },
    // 템플릿에서 빠진 항목(예: 지운 청구 범위)은 영문 키로 보이지 않게 숨긴다
    ...Object.entries(c.values).flatMap(([k, v]) => {
      const f = fields.get(k);
      return f ? [{ key: k, label: f.label, value: valueText(k, v) }] : [];
    }),
    ...hidden.map((f) => {
      const v = revealed?.[f.key];
      return revealed
        ? { key: f.key, label: f.label, value: v == null || v === '' ? '—' : valueText(f.key, v) }
        : { key: f.key, label: f.label, value: '가려 두었어요', secret: true };
    }),
    { key: 'parties', label: '청구 당사자', value: partiesText },
  ];

  return (
    <Panel
      variant="dashboard"
      className={styles.content}
      title="청구 내용"
      actions={
        editable ? (
          <Link to={`/claims/${c.id}/edit`} className={styles.textLink}>
            내용 수정
          </Link>
        ) : null
      }
    >
      <dl className={styles.tiles}>
        {tiles.map((t, i) => (
          // 고정 칸과 템플릿 항목이 같은 이름(사고일 등)일 수 있어 위치를 섞어 키를 만든다
          <div key={`${i}:${t.key}`} className={styles.tile}>
            <dt>{t.label}</dt>
            <dd>{t.value}</dd>
            {t.secret && canReveal ? (
              <button
                type="button"
                className={styles.tileAction}
                aria-label={`${t.label} 보기`}
                disabled={busy}
                onClick={() => void reveal()}
              >
                보기
              </button>
            ) : null}
          </div>
        ))}
      </dl>
    </Panel>
  );
}
