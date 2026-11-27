// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '../../app-harness';
import { DisclosurePage } from '../../../src/features/disclosure';

afterEach(cleanup);

describe('고지의무 판정(UX-33)', () => {
  it('기준일 없이 판정하면 안내하고, 입력하면 3분류 결과를 보인다', () => {
    render(<DisclosurePage />);
    expect(screen.getByText(/참고용 판정/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '판정' }));
    expect(screen.getByText('기준일을 입력해 주세요.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('기준일'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('진료일 1'), { target: { value: '2026-10-10' } });
    fireEvent.change(screen.getByLabelText('상병코드 1'), { target: { value: 'I10.9' } });
    fireEvent.change(screen.getByLabelText('상병명 1'), { target: { value: '고혈압' } });
    fireEvent.click(screen.getByRole('button', { name: '판정' }));
    expect(screen.getByText(/결과\(기준일 2026-11-01\)/)).toBeTruthy();
    expect(screen.getAllByText('고지').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/I10\.9 고혈압/).length).toBeGreaterThan(0);
  });
});
