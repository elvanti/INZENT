// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKoreanWon } from '@inzent/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { maskRrn, runAnalysis, SAMPLE_POLICY_TEXT } from '../src/features/coverage-analysis/model/analysis';
import { renderApp, signedIn } from './app-harness';

vi.mock('../src/features/coverage-analysis/model/analysis', async (orig) => {
  const actual = await orig<typeof import('../src/features/coverage-analysis/model/analysis')>();
  return { ...actual, runAnalysis: vi.fn(actual.runAnalysis) };
});

afterEach(cleanup);

const renderCoverage = () => {
  signedIn();
  renderApp('/coverage');
};

describe('/coverage', () => {
  it('사용법 보기는 다이얼로그를 열고 닫는다', () => {
    renderCoverage();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '사용법 보기' }));
    const dialog = screen.getByRole('dialog', { name: '보장분석 사용법' });
    expect(within(dialog).getByText('영상 준비 중')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /닫기/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('샘플 입력 → 분석 결과와 보장 표가 렌더된다', () => {
    renderCoverage();
    expect(screen.getByText(/저장되지 않습니다/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('증권 텍스트'), { target: { value: SAMPLE_POLICY_TEXT } });
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    expect(screen.getByRole('heading', { name: '분석 결과' })).toBeTruthy();
    expect(screen.queryByText(/파싱/)).toBeNull();
    // 성공하면 입력이 접힌다
    expect(screen.queryByLabelText('증권 텍스트')).toBeNull();
    expect(screen.getByRole('button', { name: '입력 다시 열기' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '보장별 분석' })).getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.getAllByText(/부족|충분/).length).toBeGreaterThan(0);
  });

  it('주민번호 패턴은 앞6+뒤1 만 남기고 가린다', () => {
    expect(maskRrn('홍길동 900101-1234567 계약')).toBe('홍길동 900101-1****** 계약');
  });

  it('입력 표시에서 주민번호 뒷자리가 가려지고, 분석은 원문과 같은 결과를 낸다', () => {
    const rrn = '900101-1234567';
    const text = `${rrn}\n${SAMPLE_POLICY_TEXT}`;
    const expected = runAnalysis(text);
    renderCoverage();
    fireEvent.change(screen.getByLabelText('증권 텍스트'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    expect(document.body.textContent).not.toContain('1234567');
    fireEvent.click(screen.getByRole('button', { name: '입력 다시 열기' }));
    const preview = screen.getByLabelText('입력 원문(주민번호 가림)');
    expect(preview.textContent).toContain('900101-*******');
    expect(document.body.textContent).not.toContain('1234567');
    expect(screen.queryByLabelText('증권 텍스트')).toBeNull();
    // 엔진에는 원문이 그대로 전달된다(가림 문자 '*' 없음).
    const calls = vi.mocked(runAnalysis).mock.calls.filter(([t]) => t === text);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(([t]) => !t.includes('*'))).toBe(true);
    // 표의 모든 셀이 runAnalysis(원문) 결과와 같다.
    const want = expected.rows
      .filter((r) => r.matchedRiderCount > 0)
      .map((r) => [
        r.standardName,
        formatKoreanWon(r.currentAmount),
        formatKoreanWon(r.recommendedAmount),
        formatKoreanWon(r.shortageAmount),
        r.diagnosis,
      ]);
    expect(want.length).toBeGreaterThan(0);
    const got = within(screen.getByRole('region', { name: '보장별 분석' }))
      .getAllByRole('row')
      .slice(1)
      .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent));
    expect(got).toEqual(want);
    // 가입 특약(원문명·금액)도 같다.
    const parsed = screen.getByRole('region', { name: '가입 특약' }).textContent ?? '';
    for (const r of expected.policy.riders) {
      expect(parsed).toContain(maskRrn(r.originalRawName));
      expect(parsed).toContain(formatKoreanWon(r.coverageAmount));
    }
    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    expect((screen.getByLabelText('증권 텍스트') as HTMLTextAreaElement).value).toBe(text);
  });
});
