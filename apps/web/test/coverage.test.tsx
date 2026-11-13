// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from '../src/app/routes';
import { maskRrn, SAMPLE_POLICY_TEXT } from '../src/features/coverage-analysis/analysis';
import { useSessionStore } from '../src/state/session';

afterEach(cleanup);

const renderCoverage = () => {
  useSessionStore.setState({ devLoggedIn: true });
  render(
    <MemoryRouter initialEntries={['/coverage']}>
      <AppRoutes />
    </MemoryRouter>,
  );
};

describe('/coverage', () => {
  it('샘플 입력 → 파싱 결과와 보장분석 표가 렌더된다', () => {
    renderCoverage();
    expect(screen.getByText(/저장되지 않습니다/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('증권 텍스트'), { target: { value: SAMPLE_POLICY_TEXT } });
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    expect(screen.getByRole('heading', { name: '파싱 결과' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '보장분석 결과' })).toBeTruthy();
    expect(screen.getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.getAllByText(/부족|충분/).length).toBeGreaterThan(0);
  });

  it('주민번호 패턴은 앞6+뒤1 만 남기고 가린다', () => {
    expect(maskRrn('홍길동 900101-1234567 계약')).toBe('홍길동 900101-1****** 계약');
  });
});
