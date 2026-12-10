// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from '../../app-harness';

afterEach(cleanup);

describe('고지의무 판정(UX-33)', () => {
  it('기준일 없이 판정하면 안내하고, 입력하면 3분류 결과를 보인다', () => {
    // 고객 검색(PDF 비밀번호 자동)이 API 훅을 써서 앱 안에서 그린다
    signedIn();
    renderApp('/tools/disclosure');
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

  const A = '55555555-5555-4555-8555-555555555555';
  const B = '66666666-6666-4666-8666-666666666666';
  const cust = (id: string, name: string) => ({ id, name, rrnMasked: '', version: 1, ownerUserId: 'u' });
  const manual = () => {
    fireEvent.change(screen.getByLabelText('기준일'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('진료일 1'), { target: { value: '2026-10-10' } });
    fireEvent.change(screen.getByLabelText('상병코드 1'), { target: { value: 'I10.9' } });
    fireEvent.change(screen.getByLabelText('상병명 1'), { target: { value: '고혈압' } });
    fireEvent.click(screen.getByRole('button', { name: '판정' }));
    expect(screen.getByText(/결과\(기준일 2026-11-01\)/)).toBeTruthy();
  };

  it('직접 입력으로 판정한 뒤 고객 링크 결과를 열면(제출본 없음) 이전 판정은 지운다', async () => {
    signedIn();
    fakeApi({
      [`GET /v1/customers?q=${encodeURIComponent('김')}&sort=name&limit=5&offset=0`]: () => [200, { items: [cust(B, '김고객')], total: 1 }],
      [`GET /v1/customers/${B}/unclaimed-links`]: () => [200, { items: [] }],
    });
    renderApp('/tools/disclosure');
    manual();
    fireEvent.change(screen.getByLabelText(/^고객/), { target: { value: '김' } });
    fireEvent.click(await screen.findByRole('button', { name: /^김고객/ }));
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    expect(await screen.findByText(/링크로 제출한 조회 결과가 없습니다/)).toBeTruthy();
    expect(screen.queryByText(/결과\(기준일 2026-11-01\)/)).toBeNull();
    expect((screen.getByLabelText('상병코드 1') as HTMLInputElement).value).toBe('I10.9'); // 입력 행은 그대로
  });

  it('?customer=A 응답이 늦게 와도 그사이 사용자가 고른 B 를 A 로 바꾸지 않는다', async () => {
    signedIn();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const api = fakeApi({
      [`GET /v1/customers/${A}`]: async () => (await gate, [200, cust(A, '이프리셋')]),
      [`GET /v1/customers?q=${encodeURIComponent('김')}&sort=name&limit=5&offset=0`]: () => [200, { items: [cust(B, '김고객')], total: 1 }],
      [`GET /v1/customers/${A}/unclaimed-links`]: () => [200, { items: [] }],
    });
    renderApp(`/tools/disclosure?customer=${A}`);
    fireEvent.change(await screen.findByLabelText(/^고객/), { target: { value: '김' } });
    fireEvent.click(await screen.findByRole('button', { name: /^김고객/ }));
    expect((screen.getByLabelText(/^고객/) as HTMLInputElement).value).toBe('김고객');
    release();
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/customers/${A}`)).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect((screen.getByLabelText(/^고객/) as HTMLInputElement).value).toBe('김고객');
    expect(api.calls.some((c) => c.key === `GET /v1/customers/${A}/unclaimed-links`)).toBe(false);
  });
});
