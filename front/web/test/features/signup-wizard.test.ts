import { describe, expect, it } from 'vitest';
import {
  canProceed,
  emptyDraft,
  moveStep,
  stepErrors,
  stepForError,
  stepsFor,
} from '../../src/features/auth/model/signupWizard';

// 단계형 가입 상태기계(순수): 유형별 단계, 단계별 검사, 서버 오류 → 돌아갈 단계
describe('단계형 가입 모델', () => {
  it('유형별 단계: 개인은 완료 화면 없이, 링크로 온 참여는 유형 고르기를 건너뛴다', () => {
    expect(stepsFor(null)).toEqual(['kind', 'account', 'review']);
    expect(stepsFor('solo')).toEqual(['kind', 'account', 'review']);
    expect(stepsFor('create')).toEqual(['kind', 'org', 'account', 'review', 'done']);
    expect(stepsFor('join')).toEqual(['kind', 'code', 'account', 'review', 'done']);
    expect(stepsFor('join', true)).toEqual(['code', 'account', 'review', 'done']);
  });

  it('링크 코드가 있으면 참여로 시작, 팀도 채운다', () => {
    expect(emptyDraft({ code: 'abcd-2345', teamId: 't1' })).toMatchObject({ kind: 'join', code: 'abcd-2345', teamId: 't1' });
    expect(emptyDraft().kind).toBeNull();
  });

  it('단계별 검사: 코드는 서버 확인을 거친 같은 코드여야 다음으로', () => {
    const d = { ...emptyDraft(), kind: 'join' as const, code: 'abcd-2345' };
    expect(stepErrors('code', d).code).toBe('조직 코드를 확인해 주세요.');
    expect(canProceed('code', { ...d, verifiedCode: 'ABCD2345' })).toBe(true);
    expect(canProceed('code', { ...d, code: 'abcd-2346', verifiedCode: 'ABCD2345' })).toBe(false);
    expect(stepErrors('code', { ...d, code: '12' }).code).toBe('조직 코드 8자리를 적어 주세요.');
  });

  it('계정·조직 이름 검사', () => {
    const ok = { ...emptyDraft(), name: '김설계', email: 'p@x.com', password: 'correct horse battery', confirm: 'correct horse battery' };
    expect(canProceed('account', ok)).toBe(true);
    expect(Object.keys(stepErrors('account', { ...ok, email: 'nope', confirm: 'x' })).sort()).toEqual(['confirm', 'email']);
    expect(stepErrors('account', { ...ok, password: 'short', confirm: 'short' }).password).toBe('12자 이상으로 정해 주세요.');
    expect(canProceed('org', { ...ok, orgName: '  ' })).toBe(false);
    expect(canProceed('org', { ...ok, orgName: '가나 지점' })).toBe(true);
    expect(canProceed('kind', emptyDraft())).toBe(false);
  });

  it('서버 오류는 고칠 단계로, 이동은 처음·끝에서 멈춘다', () => {
    expect(stepForError('email_taken')).toBe('account');
    expect(stepForError('join_not_acceptable')).toBe('code');
    expect(stepForError('server_error')).toBeNull();
    const s = stepsFor('create');
    expect(moveStep(s, 'kind', -1)).toBe('kind');
    expect(moveStep(s, 'org', 1)).toBe('account');
    expect(moveStep(s, 'done', 1)).toBe('done');
  });
});
