// @vitest-environment jsdom
// 수정 화면: 불러온 청구 값이 사고정보 기본값 채우기에 지워지면 안 된다(StrictMode 에서 효과가 두 번 돌 때 — 브라우저 점검 2026-11-29)
import { StrictMode, useEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ClaimFields } from '../src/features/claims/components/ClaimForm';
import type { Values } from '../src/features/claims/model/formState';
import { TEMPLATES } from '../src/features/claims/model/templates';

const life = TEMPLATES.find((t) => t.id === 'life/v2')!.template;
afterEach(cleanup);

function Host({ loaded }: { loaded: Values }) {
  const [values, setValues] = useState<Values>({});
  const done = useRef(false);
  // ClaimEdit 처럼 한 번만 불러온 값을 현재 값에 합친다
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    setValues((cur) => ({ ...cur, ...loaded }));
  }, [loaded]);
  return <ClaimFields template={life} values={values} onValues={setValues} context={{}} showAll />;
}

describe('수정 화면 값 불러오기', () => {
  it('StrictMode 에서도 불러온 청구 사유가 체크된 채로 남는다', () => {
    render(
      <StrictMode>
        <Host loaded={{ claim_reasons: ['hospitalization', 'diagnosis'], beneficiary_relation: 'self', accident_detail_mode: 'attached' }} />
      </StrictMode>,
    );
    expect(screen.getByRole('checkbox', { name: '입원' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: '진단' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: '본인' }).getAttribute('aria-checked')).toBe('true');
  });
  it('사고정보 방식이 비어 있으면 첨부서류 대체로 채운다', () => {
    render(
      <StrictMode>
        <Host loaded={{ claim_reasons: ['diagnosis'] }} />
      </StrictMode>,
    );
    expect(screen.getByText(/사고 내용은 첨부서류로 대체합니다/)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: '진단' }).getAttribute('aria-checked')).toBe('true');
  });
});
