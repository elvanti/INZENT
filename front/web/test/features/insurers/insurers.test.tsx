// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { fakeApi } from '../../app-harness';
import { store } from '../../../src/state/store';
import { InsurersPage } from '../../../src/features/insurers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () => {
  fakeApi({
    'GET /v1/insurers?line=non_life': () => [200, { items: [] }],
    'GET /v1/insurers?line=life': () => [200, { items: [] }],
  });
  return render(
    <Provider store={store}>
      <InsurersPage />
    </Provider>,
  );
};

describe('보험사 목록(UX-34)', () => {
  it('검색과 분류 필터로 목록이 줄고, 팩스 복사 버튼이 클립보드에 쓴다', () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    renderPage();
    const all = screen.getAllByRole('listitem').length;
    fireEvent.change(screen.getByLabelText('보험사 검색'), { target: { value: '삼성화재' } });
    expect(screen.getAllByRole('listitem').length).toBeLessThan(all);
    expect(screen.getByText('삼성화재', { selector: '[data-slot=card-title]' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '삼성화재 팩스 번호 복사' }));
    expect(writeText).toHaveBeenCalledWith('0505-162-0872');
    fireEvent.change(screen.getByLabelText('보험사 검색'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('radio', { name: '공제회사' }));
    expect(screen.getAllByRole('listitem').length).toBe(6);
  });
});
