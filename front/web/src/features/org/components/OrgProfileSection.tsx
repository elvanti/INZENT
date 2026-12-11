import { useState, type FormEvent } from 'react';
import { formatJoinCode, roleCan } from '@inzent/shared';
import { Badge, Button, DescriptionList, Dialog, Notice, Panel, Select, Textarea, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import type { GetOrganizationApiResponse } from '../../../platform/api/generated';
import { copyText, joinLinkUrl, ROLE_LABELS } from '../../auth';
import { useStepUp } from '../../security';
import {
  useGetOrganizationQuery,
  useGetOrgChartQuery,
  useRotateJoinCodeMutation,
  useSetMemberOfficeMutation,
  useUpdateOrganizationMutation,
} from '../api';
import { useOrgActor } from './useOrgActor';

type Org = GetOrganizationApiResponse;

/** 조직 정보: 조직 코드·가입 링크(보조자 제외), 이름·전화·소개(설정 권한), 대표자·관리자(대표자가 임명·해임) */
export function OrgProfileSection() {
  const org = useGetOrganizationQuery();
  const chart = useGetOrgChartQuery();
  const actor = useOrgActor(chart.data);
  if (org.isError)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(org.error).message}
      </Notice>
    );
  if (!org.data) return <p role="status">불러오는 중…</p>;
  return (
    <div className={page.stack}>
      {roleCan(actor.role, 'join_code.read') ? (
        <JoinCodePanel org={org.data} canRotate={roleCan(actor.role, 'join_code.rotate')} />
      ) : null}
      {roleCan(actor.role, 'tenant.settings') ? <InfoForm org={org.data} /> : <InfoView org={org.data} />}
      <OfficersPanel org={org.data} canManage={roleCan(actor.role, 'tenant.transfer_ownership')} me={actor.userId} />
    </div>
  );
}

function JoinCodePanel({ org, canRotate }: { org: Org; canRotate: boolean }) {
  const chart = useGetOrgChartQuery();
  const [team, setTeam] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [failedText, setFailedText] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [rotate, { isLoading }] = useRotateJoinCodeMutation();
  const [error, setError] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    const ok = await copyText(text);
    setFailedText(ok ? '' : text);
    setCopied(ok ? what : 'fail');
  };
  const doRotate = async () => {
    setError(null);
    try {
      await rotate().unwrap();
      setCopied(null);
      setConfirm(false);
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  const code = org.joinCode;
  return (
    <Panel
      title="조직 코드·가입 링크"
      actions={
        canRotate ? (
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            코드 다시 발급
          </Button>
        ) : null
      }
    >
      {code ? (
        <>
          <p>
            조직 코드 <strong aria-label="조직 코드">{formatJoinCode(code)}</strong>
          </p>
          <p className={page.muted}>
            코드나 링크로 가입한 사람은 승인 대기가 됩니다. 팀을 고르면 그 팀으로 신청하는 링크가 만들어집니다.
          </p>
          <Select
            label="링크에 담을 팀"
            placeholder="팀 고르지 않음"
            options={(chart.data?.teams ?? []).map((t) => ({ value: t.id, label: t.name }))}
            value={team}
            onValueChange={setTeam}
          />
          <div className={page.spread}>
            <Button variant="secondary" onClick={() => void copy('code', formatJoinCode(code))}>
              코드 복사
            </Button>
            <Button onClick={() => void copy('link', joinLinkUrl(code, team || null))}>가입 링크 복사</Button>
          </div>
          {copied ? (
            <Notice role="status" tone={copied === 'fail' ? 'warning' : 'success'}>
              {copied === 'fail' ? (
                <>
                  복사하지 못했습니다. 아래 내용을 직접 선택해 복사해 주세요.
                  <br />
                  <code>{failedText}</code>
                </>
              ) : copied === 'code' ? (
                '조직 코드를 복사했습니다.'
              ) : (
                '가입 링크를 복사했습니다.'
              )}
            </Notice>
          ) : null}
        </>
      ) : (
        <Notice>아직 조직 코드가 없습니다.{canRotate ? ' [코드 다시 발급]으로 만들 수 있습니다.' : ''}</Notice>
      )}
      <Dialog
        open={confirm}
        variant="center"
        onOpenChange={setConfirm}
        title="조직 코드를 다시 발급할까요?"
        description="이전 코드와 그 코드로 만든 가입 링크는 바로 쓸 수 없게 됩니다. 이미 가입한 구성원과 승인 대기 중인 신청은 그대로입니다."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              취소
            </Button>
            <Button loading={isLoading} onClick={() => void doRotate()}>
              다시 발급
            </Button>
          </>
        }
      >
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
      </Dialog>
    </Panel>
  );
}

function InfoView({ org }: { org: Org }) {
  return (
    <Panel title="조직 정보">
      <DescriptionList
        items={[
          { label: '이름', value: org.name },
          { label: '전화', value: org.phone },
          { label: '소개', value: org.intro },
        ]}
      />
    </Panel>
  );
}

function InfoForm({ org }: { org: Org }) {
  const [save, { isLoading }] = useUpdateOrganizationMutation();
  const [name, setName] = useState(org.name);
  const [phone, setPhone] = useState(org.phone ?? '');
  const [intro, setIntro] = useState(org.intro ?? '');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await save({ body: { name: name.trim(), phone: phone.trim(), intro: intro.trim() } }).unwrap();
      setMsg({ tone: 'success', text: '조직 정보를 저장했습니다.' });
    } catch (err) {
      setMsg({ tone: 'danger', text: errorOf(err).message });
    }
  };
  return (
    <Panel title="조직 정보" as="form" noValidate onSubmit={(e) => void submit(e)}>
      <div className={page.stack}>
        <TextField label="이름" required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label="전화"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Textarea label="소개" value={intro} onChange={(e) => setIntro(e.target.value)} />
        {msg ? (
          <Notice role={msg.tone === 'danger' ? 'alert' : 'status'} tone={msg.tone}>
            {msg.text}
          </Notice>
        ) : null}
        <Button type="submit" loading={isLoading} disabled={!name.trim()}>
          저장
        </Button>
      </div>
    </Panel>
  );
}

const OFFICE_LABEL = { owner: ROLE_LABELS.owner, admin: ROLE_LABELS.admin } as const;

/** 대표자·관리자. 임명·해임은 대표자만(최근 2단계 인증 필요, 서버가 요구하면 다시 묻는다). 자기 자신과 마지막 대표자는 서버가 막는다 */
function OfficersPanel({ org, canManage, me }: { org: Org; canManage: boolean; me: string }) {
  const chart = useGetOrgChartQuery();
  const [setOffice, { isLoading }] = useSetMemberOfficeMutation();
  const [who, setWho] = useState('');
  const [office, setOfficeValue] = useState<'owner' | 'admin'>('admin');
  const [error, setError] = useState<string | null>(null);
  const ensureStepUp = useStepUp();
  // 직책 변경은 최근 2단계 인증이 필요하다. 서버가 mfa_required 로 거절하면 본인 확인 뒤 한 번만 다시 보낸다
  const run = async (userId: string, next: 'owner' | 'admin' | null) => {
    setError(null);
    const send = () => setOffice({ userId, body: { office: next } }).unwrap();
    try {
      try {
        await send();
      } catch (e) {
        if (errorOf(e).code !== 'mfa_required' || !(await ensureStepUp({ force: true }))) throw e;
        await send();
      }
      setWho('');
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  const officerIds = new Set(org.officers.map((o) => o.userId));
  // 팀장은 팀장 임명으로만 바뀌므로 먼저 팀장에서 내려야 한다
  const candidates = (chart.data?.members ?? []).filter(
    (m) => !officerIds.has(m.userId) && (m.role === 'planner' || m.role === 'assistant'),
  );
  return (
    <Panel title="대표자·관리자">
      <ul className={page.list} aria-label="대표자·관리자 목록">
        {org.officers.map((o) => (
          <li key={o.userId} className={page.spread}>
            <span>
              <strong>{o.name}</strong>{' '}
              <Badge tone={o.office === 'owner' ? 'info' : 'neutral'}>{OFFICE_LABEL[o.office]}</Badge>
            </span>
            {canManage && o.userId !== me ? (
              <Button
                variant="ghost"
                aria-label={`${o.name} 해임`}
                disabled={isLoading}
                onClick={() => void run(o.userId, null)}
              >
                해임
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className={page.stack}>
          <Select
            label="임명할 사람"
            options={candidates.map((m) => ({ value: m.userId, label: `${m.name} (${ROLE_LABELS[m.role]})` }))}
            value={who}
            onValueChange={setWho}
          />
          <Select
            label="직책"
            required
            options={[
              { value: 'admin', label: OFFICE_LABEL.admin },
              { value: 'owner', label: OFFICE_LABEL.owner },
            ]}
            value={office}
            onValueChange={(v) => v && setOfficeValue(v as 'owner' | 'admin')}
          />
          <Button variant="secondary" disabled={!who} loading={isLoading} onClick={() => void run(who, office)}>
            임명
          </Button>
        </div>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
