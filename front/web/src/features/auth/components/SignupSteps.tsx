// 단계형 가입의 단계별 화면 조각. 상태는 SignupPage 가 가지고, 각 단계는 받은 값만 그린다(한 화면 한 가지 일).
import { useEffect, useRef, useState } from 'react';
import { Button, Notice, RadioGroup, Select, TextField } from '@inzent/ui';
import { formatJoinCode, normalizeJoinCode } from '@inzent/shared';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useLazyPreviewJoinCodeQuery, useListJoinParentCandidatesQuery } from '../api';
import { copyText, joinLinkUrl } from '../browser';
import { PASSWORD_MIN } from '../model/roles';
import type { SignupDraft, SignupKind, StepId } from '../model/signupWizard';
import styles from './SignupSteps.module.css';

type Errors = Partial<Record<keyof SignupDraft, string>>;
type Patch = (p: Partial<SignupDraft>) => void;

const KIND_OPTIONS: { value: SignupKind; title: string; help: string }[] = [
  { value: 'solo', title: '개인으로 시작', help: '혼자 쓰는 설계사. 나중에 조직 코드로 조직에 참여할 수 있습니다.' },
  {
    value: 'create',
    title: '조직 만들기',
    help: '지점·대리점 대표자. 조직 코드와 가입 링크를 받아 구성원을 초대합니다.',
  },
  {
    value: 'join',
    title: '조직에 참여',
    help: '조직 코드나 가입 링크를 받았어요. 대표자·팀장이 승인하면 쓸 수 있습니다.',
  },
];

export function KindStep({ value, onChange }: { value: SignupKind | null; onChange: (k: SignupKind) => void }) {
  return (
    <RadioGroup
      legend="어떻게 시작할까요?"
      value={value ?? undefined}
      onValueChange={(v) => onChange(v as SignupKind)}
      options={KIND_OPTIONS.map((o) => ({
        value: o.value,
        label: (
          <>
            <span className={styles.choiceTitle}>{o.title}</span>
            <span className={styles.choiceHelp}>{o.help}</span>
          </>
        ),
      }))}
    />
  );
}

export function OrgStep({ draft, patch, errors }: { draft: SignupDraft; patch: Patch; errors: Errors }) {
  return (
    <div className={page.form}>
      <p className={page.note}>가입하는 분이 조직의 대표자가 됩니다. 이름은 나중에 조직 관리에서 바꿀 수 있습니다.</p>
      <TextField
        label="조직 이름"
        required
        maxLength={50}
        autoComplete="organization"
        placeholder="예: 가나 지점"
        error={errors.orgName}
        value={draft.orgName}
        onChange={(e) => patch({ orgName: e.target.value })}
      />
    </div>
  );
}

/** 코드 입력 → [확인] → 조직 이름을 보여 주고 팀·상위자 고르기. 링크로 왔으면 코드·팀이 채워져 있고 바로 확인한다 */
export function CodeStep({
  draft,
  patch,
  errors,
  onVerified,
}: {
  draft: SignupDraft;
  patch: Patch;
  errors: Errors;
  /** 확인된 조직 이름(확인·고치기 단계에서 보여 준다) */
  onVerified?: (tenantName: string) => void;
}) {
  const [preview, result] = useLazyPreviewJoinCodeQuery();
  const [checkError, setCheckError] = useState<string | null>(null);
  const normalized = normalizeJoinCode(draft.code);
  const org = draft.verifiedCode && draft.verifiedCode === normalized ? result.data : undefined;
  const members = useListJoinParentCandidatesQuery(
    { code: draft.verifiedCode ?? '', teamId: draft.teamId ?? undefined },
    { skip: !org },
  );

  // 확인 응답이 오는 사이 코드·팀을 바꿀 수 있다. 늦게 온 응답은 버리고, 팀은 응답이 온 때의 선택을 본다
  const seq = useRef(0);
  const latest = useRef(draft);
  latest.current = draft;
  const check = async (code = normalized) => {
    setCheckError(null);
    if (!code) return;
    const mine = ++seq.current;
    try {
      const r = await preview({ code }).unwrap();
      if (mine !== seq.current || normalizeJoinCode(latest.current.code) !== code) return;
      const teamId = latest.current.teamId;
      patch({ verifiedCode: code, teamId: !teamId || r.teams.some((t) => t.id === teamId) ? teamId : null });
      onVerified?.(r.tenantName);
    } catch (e) {
      if (mine !== seq.current) return;
      patch({ verifiedCode: null });
      const err = errorOf(e);
      setCheckError(
        err.code === 'not_found' ? '맞는 조직 코드가 없습니다. 받은 코드를 다시 확인해 주세요.' : err.message,
      );
    }
  };
  // 링크로 들어왔거나(코드가 미리 채워짐) 확인 화면에서 고치러 돌아왔으면 다시 확인해 조직·팀을 보여 준다(같은 코드는 캐시)
  useEffect(() => {
    if (normalized) void check(normalized);
  }, []);

  return (
    <div className={page.form}>
      <div className={styles.inline}>
        <TextField
          label="조직 코드"
          required
          autoComplete="off"
          placeholder="XXXX-XXXX"
          help="대표자·팀장에게 받은 8자리 코드"
          error={checkError ?? (draft.code && !normalized ? errors.code : undefined)}
          value={draft.code}
          onChange={(e) => patch({ code: e.target.value, verifiedCode: null, parentUserId: null })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void check();
            }
          }}
        />
        <Button variant="secondary" onClick={() => void check()} disabled={!normalized} loading={result.isFetching}>
          확인
        </Button>
      </div>
      {org ? (
        <>
          <Notice tone="success">
            <strong>{org.tenantName}</strong>에 참여를 신청합니다.
          </Notice>
          {org.teams.length ? (
            <Select
              label="팀"
              help="소속될 팀을 고르면 그 팀 팀장이 승인합니다."
              placeholder="팀 없음(대표자가 승인)"
              options={org.teams.map((t) => ({ value: t.id, label: t.name }))}
              value={draft.teamId ?? ''}
              onValueChange={(v) => patch({ teamId: v || null, parentUserId: null })}
            />
          ) : null}
          <Select
            label="상위자(선택)"
            help="조직도에서 바로 위에 둘 사람. 정하지 않으면 팀장 아래에 둡니다."
            placeholder="정하지 않음"
            options={(members.data?.members ?? []).map((m) => ({ value: m.userId, label: m.name }))}
            value={draft.parentUserId ?? ''}
            onValueChange={(v) => patch({ parentUserId: v || null })}
          />
        </>
      ) : null}
    </div>
  );
}

export function AccountStep({ draft, patch, errors }: { draft: SignupDraft; patch: Patch; errors: Errors }) {
  // 오류는 손댄 칸만 보여 준다(처음 들어온 화면이 빨갛지 않게)
  const [touched, setTouched] = useState<Partial<Record<keyof SignupDraft, boolean>>>({});
  const show = (k: keyof SignupDraft) => ((touched[k] || draft[k]) && errors[k]) || undefined;
  const field = (k: 'name' | 'email' | 'password' | 'confirm') => ({
    value: draft[k],
    onChange: (e: { target: { value: string } }) => patch({ [k]: e.target.value }),
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
    error: show(k),
  });
  return (
    <div className={page.form}>
      <TextField label="이름" required autoComplete="name" maxLength={50} {...field('name')} />
      <TextField label="이메일" type="email" required autoComplete="email" {...field('email')} />
      <TextField
        label="비밀번호"
        type="password"
        required
        autoComplete="new-password"
        help={`${PASSWORD_MIN}자 이상. 긴 문장형 비밀번호를 권합니다.`}
        {...field('password')}
      />
      <TextField label="비밀번호 확인" type="password" required autoComplete="new-password" {...field('confirm')} />
    </div>
  );
}

const KIND_TITLE: Record<SignupKind, string> = { solo: '개인으로 시작', create: '조직 만들기', join: '조직에 참여' };

/** 보낼 내용을 한 번에 보여 주고 단계별로 "고치기". 비밀번호는 보여 주지 않는다 */
export function ReviewStep({
  draft,
  orgLabel,
  fromLink,
  onEdit,
}: {
  draft: SignupDraft;
  /** 참여할 조직 이름(코드 확인 결과) */
  orgLabel: string | null;
  fromLink: boolean;
  onEdit: (s: StepId) => void;
}) {
  const rows: { label: string; value: string; step: StepId | null }[] = [
    { label: '가입 방법', value: KIND_TITLE[draft.kind ?? 'solo'], step: fromLink ? null : 'kind' },
    ...(draft.kind === 'create' ? [{ label: '조직 이름', value: draft.orgName.trim(), step: 'org' as const }] : []),
    ...(draft.kind === 'join'
      ? [
          {
            label: '참여할 조직',
            value: `${orgLabel ?? ''} (${formatJoinCode(draft.verifiedCode ?? '')})`,
            step: 'code' as const,
          },
        ]
      : []),
    { label: '이름', value: draft.name.trim(), step: 'account' },
    { label: '이메일', value: draft.email.trim(), step: 'account' },
  ];
  return (
    <div className={page.form}>
      <p className={page.note}>아래 내용으로 가입합니다. 고칠 것이 있으면 [고치기]를 누르세요.</p>
      <dl className={styles.review}>
        {rows.map((r) => (
          <div key={r.label} className={styles.reviewRow}>
            <dt className={styles.reviewLabel}>{r.label}</dt>
            <dd className={styles.reviewValue}>{r.value}</dd>
            {r.step ? (
              <Button variant="ghost" onClick={() => onEdit(r.step!)} aria-label={`${r.label} 고치기`}>
                고치기
              </Button>
            ) : null}
          </div>
        ))}
      </dl>
      <p className={page.note}>
        가입 직후 서비스 이용약관·개인정보 처리방침·처리 위탁에 동의해야 서비스를 쓸 수 있습니다.
      </p>
    </div>
  );
}

/** 조직을 만들었으면 코드·링크(복사), 참여했으면 승인 대기 안내 */
export function DoneStep({
  kind,
  joinCode,
  orgLabel,
}: {
  kind: SignupKind;
  joinCode: string | null;
  orgLabel: string | null;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => setCopied((await copyText(text)) ? what : null);
  if (kind === 'join')
    return (
      <Notice tone="info" role="status">
        <strong>{orgLabel}</strong>에 참여를 신청했습니다. 대표자나 팀장이 승인하면 이 조직을 쓸 수 있습니다. 승인
        전에는 조직 선택 화면에 &lsquo;승인 대기&rsquo;로 보입니다.
      </Notice>
    );
  if (!joinCode) return null;
  const link = joinLinkUrl(joinCode);
  return (
    <div className={page.form}>
      <Notice tone="success" role="status">
        조직을 만들었습니다. 구성원에게 아래 코드나 가입 링크를 보내 주세요. 가입한 사람은 승인한 뒤에 들어옵니다.
      </Notice>
      <div className={styles.share}>
        <span className={page.label}>조직 코드</span>
        <span className={styles.code}>{formatJoinCode(joinCode)}</span>
        <Button variant="secondary" onClick={() => void copy('code', formatJoinCode(joinCode))}>
          코드 복사
        </Button>
      </div>
      <div className={styles.share}>
        <span className={page.label}>가입 링크</span>
        <span className={page.secret}>{link}</span>
        <Button variant="secondary" onClick={() => void copy('link', link)}>
          링크 복사
        </Button>
      </div>
      {copied ? (
        <p className={page.note} role="status">
          {copied === 'code' ? '코드를' : '링크를'} 복사했습니다.
        </p>
      ) : null}
    </div>
  );
}
