// 단계형 가입(절차적 UX)의 순수 로직: 가입 유형별 단계 순서, 단계별 입력 검사, 서버 오류 → 돌아갈 단계.
// 화면 하나에 한 가지 일만 묻고, 확인 단계에서 모은 값을 보여 준 뒤 한 번에 보낸다. UI·React 비의존.
import { normalizeJoinCode } from '@yuzu/shared';
import { PASSWORD_MIN } from './roles';

export type SignupKind = 'solo' | 'create' | 'join';
export type StepId = 'kind' | 'org' | 'code' | 'account' | 'review' | 'done';

export const STEP_LABELS: Record<StepId, string> = {
  kind: '가입 방법',
  org: '조직 정보',
  code: '조직 코드',
  account: '계정',
  review: '확인',
  done: '완료',
};

/** 단계 제목(시안 A02·A11–A14). 완료는 가입 방법에 따라 다르다 */
export function stepTitle(step: StepId, kind: SignupKind | null): string {
  switch (step) {
    case 'kind':
      return '어떻게 시작할까요?';
    case 'org':
      return '조직 정보';
    case 'code':
      return '조직 코드';
    case 'account':
      return '계정 정보';
    case 'review':
      return '입력한 정보를 확인해주세요.';
    case 'done':
      return kind === 'join' ? '참여 신청을 보냈어요.' : '회원가입이 완료됐어요.';
  }
}

/** 제목 아래 안내(줄마다 한 문장). 없으면 빈 배열 */
export function stepNote(step: StepId, kind: SignupKind | null): string[] {
  switch (step) {
    case 'org':
      return ['가입자가 조직의 대표자로 등록됩니다.', '이름은 나중에 조직 관리에서 바꿀 수 있습니다.'];
    case 'code':
      return ['대표자·팀장에게 받은 8자리 조직 코드를 입력해주세요.'];
    case 'account':
      return ['로그인할 때 쓸 이메일과 비밀번호를 입력해주세요.'];
    case 'done':
      return kind === 'create' ? ['구성원에게 조직 코드나 가입 링크를 보내 주세요.'] : [];
    default:
      return [];
  }
}

export interface SignupDraft {
  kind: SignupKind | null;
  orgName: string;
  code: string;
  /** 서버 미리보기로 확인한 코드(정규화). 입력이 바뀌면 다시 확인해야 한다 */
  verifiedCode: string | null;
  teamId: string | null;
  parentUserId: string | null;
  name: string;
  email: string;
  password: string;
  confirm: string;
}

export const emptyDraft = (preset?: { code?: string | null; teamId?: string | null }): SignupDraft => ({
  kind: preset?.code ? 'join' : null,
  orgName: '',
  code: preset?.code ?? '',
  verifiedCode: null,
  teamId: preset?.teamId ?? null,
  parentUserId: null,
  name: '',
  email: '',
  password: '',
  confirm: '',
});

/**
 * 유형별 단계. 가입 링크(코드가 든 주소)로 왔으면 유형 고르기를 건너뛴다.
 * 개인 가입은 완료 화면 없이 바로 서비스로 들어간다(보여 줄 코드·대기 안내가 없다).
 */
export function stepsFor(kind: SignupKind | null, fromLink = false): StepId[] {
  switch (kind) {
    case 'create':
      return ['kind', 'org', 'account', 'review', 'done'];
    case 'join':
      return fromLink ? ['code', 'account', 'review', 'done'] : ['kind', 'code', 'account', 'review', 'done'];
    default:
      return ['kind', 'account', 'review'];
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 단계의 칸별 오류(비어 있으면 통과). 아직 손대지 않은 빈 칸도 오류로 본다 — 화면은 touched 일 때만 보여 준다 */
export function stepErrors(step: StepId, d: SignupDraft): Partial<Record<keyof SignupDraft, string>> {
  const e: Partial<Record<keyof SignupDraft, string>> = {};
  switch (step) {
    case 'kind':
      if (!d.kind) e.kind = '가입 방법을 골라 주세요.';
      break;
    case 'org': {
      const n = d.orgName.trim();
      if (!n) e.orgName = '조직 이름을 적어 주세요.';
      else if (n.length > 50) e.orgName = '50자 안으로 적어 주세요.';
      break;
    }
    case 'code': {
      const c = normalizeJoinCode(d.code);
      if (!c) e.code = '조직 코드 8자리를 적어 주세요.';
      else if (d.verifiedCode !== c) e.code = '조직 코드를 확인해 주세요.';
      break;
    }
    case 'account':
      if (!d.name.trim()) e.name = '이름을 적어 주세요.';
      else if (d.name.trim().length > 50) e.name = '50자 안으로 적어 주세요.';
      if (!EMAIL.test(d.email.trim())) e.email = '이메일 형식이 아닙니다.';
      if (d.password.length < PASSWORD_MIN) e.password = `${PASSWORD_MIN}자 이상으로 정해 주세요.`;
      if (d.confirm !== d.password) e.confirm = '비밀번호가 서로 다릅니다.';
      break;
  }
  return e;
}

export const canProceed = (step: StepId, d: SignupDraft) => Object.keys(stepErrors(step, d)).length === 0;

/** 서버 오류 코드 → 고칠 단계(그 단계로 돌아가 오류를 보여 준다). 모르는 오류는 확인 단계에 그대로 */
export function stepForError(code: string | undefined): StepId | null {
  switch (code) {
    case 'email_taken':
    case 'validation_failed':
      return 'account';
    case 'join_not_acceptable':
    case 'not_found':
      return 'code';
    default:
      return null;
  }
}

/** 이전·다음 단계(처음·끝이면 그대로) */
export function moveStep(steps: readonly StepId[], cur: StepId, dir: 1 | -1): StepId {
  const i = steps.indexOf(cur);
  if (i < 0) return steps[0]!;
  return steps[Math.min(Math.max(i + dir, 0), steps.length - 1)]!;
}
