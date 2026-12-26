// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../src/atoms/otp-input';
import { QrCode } from '../src/atoms/qr-code';
import { RrnInput } from '../src/molecules/rrn-input';
import { SensitiveField } from '../src';
import { useState } from 'react';

afterEach(cleanup);

describe('RrnInput', () => {
  const analyze = (f: string, b: string) => ({ valid: f.length === 6 && b.length === 7, warning: null });
  it('뒷자리 기본 가림, 토글로 보기, 포커스 이탈 시 재가림, onChange 형태', () => {
    const fn = vi.fn();
    render(<RrnInput label="주민번호" analyze={analyze} onChange={fn} />);
    const front = screen.getByLabelText('주민등록번호 앞 6자리');
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    // 시안 08 고객 등록-03: 칸 안 안내 글자
    expect([front.getAttribute('placeholder'), back.placeholder]).toEqual(['앞 6자리', '뒤 7자리']);
    fireEvent.change(front, { target: { value: '90-0101x' } });
    fireEvent.change(back, { target: { value: '1234568' } });
    expect(fn).toHaveBeenLastCalledWith({ front6: '900101', back7: '1234568', valid: true });
    expect(back.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: '보기' }));
    expect(back.type).toBe('text');
    fireEvent.blur(back, { relatedTarget: document.body });
    expect(back.type).toBe('password');
  });
  it('토글 버튼 mousedown은 포커스 이동을 막아 Safari에서 재가림 후 재토글이 없다', () => {
    render(<RrnInput label="주민번호" analyze={analyze} onChange={vi.fn()} />);
    const btn = screen.getByRole('button', { name: '보기' });
    expect(fireEvent.mouseDown(btn)).toBe(false);
  });
  it('앞 6자리를 채우면 뒤 칸으로 포커스, 평문이 속성에 남지 않음', () => {
    render(<RrnInput label="주민번호" analyze={analyze} onChange={vi.fn()} />);
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    fireEvent.change(screen.getByLabelText('주민등록번호 앞 6자리'), { target: { value: '900101' } });
    expect(document.activeElement).toBe(back);
    fireEvent.change(back, { target: { value: '1234568' } });
    fireEvent.click(screen.getByRole('button', { name: '보기' }));
    const attrs = [...document.querySelectorAll('*')].flatMap((el) =>
      [...el.attributes].filter((a) => a.name !== 'value').map((a) => a.value),
    );
    expect(attrs.some((v) => v.includes('1234568'))).toBe(false);
  });
});

describe('RrnInput·SensitiveField 가림·분할(CodeRabbit 지적)', () => {
  const analyze = (f: string, b: string) => ({ valid: f.length === 6 && b.length === 7, warning: null });
  it('보기 버튼에서 포커스가 밖으로 나가도 다시 가린다', () => {
    render(<RrnInput label="주민번호" analyze={analyze} onChange={vi.fn()} />);
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    const btn = screen.getByRole('button', { name: '보기' });
    fireEvent.click(btn);
    expect(back.type).toBe('text');
    fireEvent.blur(btn, { relatedTarget: document.body });
    expect(back.type).toBe('password');
  });
  it('값을 불러오기 전에 그려졌으면 늦게 온 기본값을 받는다(고치기 전까지)', () => {
    const fn = vi.fn();
    const { rerender } = render(<RrnInput label="주민번호" analyze={analyze} onChange={fn} />);
    rerender(<RrnInput label="주민번호" analyze={analyze} onChange={fn} defaultFront6="900101" defaultBack7="1234568" />);
    const front = screen.getByLabelText('주민등록번호 앞 6자리') as HTMLInputElement;
    expect(front.value).toBe('900101');
    fireEvent.change(front, { target: { value: '90010' } });
    expect(fn).toHaveBeenLastCalledWith({ front6: '90010', back7: '1234568', valid: false });
  });
  it('SensitiveField: 앞자리를 줄여도 뒷자리 숫자가 앞 칸으로 넘어오지 않는다', () => {
    function W() {
      const [v, setV] = useState('9001011234568');
      return <SensitiveField kind="rrn" label="주민등록번호" value={v} onChange={setV} />;
    }
    render(<W />);
    const front = screen.getByLabelText('주민등록번호 앞 6자리') as HTMLInputElement;
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    fireEvent.change(front, { target: { value: '90010' } });
    expect([front.value, back.value]).toEqual(['90010', '1234568']);
  });
});

describe('OtpInput', () => {
  it('붙여넣기는 숫자만 6칸에 분배하고 완료 콜백', () => {
    const done = vi.fn();
    function W() {
      const [v, setV] = useState('');
      return <OtpInput value={v} onChange={setV} onComplete={done} />;
    }
    render(<W />);
    const cells = screen.getAllByRole('textbox') as HTMLInputElement[];
    fireEvent.paste(cells[0]!, { clipboardData: { getData: () => '12 34-56789' } });
    expect(cells.map((c) => c.value).join('')).toBe('123456');
    expect(done).toHaveBeenCalledWith('123456');
    fireEvent.paste(cells[0]!, { clipboardData: { getData: () => '654321' } });
    expect(done).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenLastCalledWith('654321');
  });
  it('숫자 아닌 입력 거부, 미완성은 onComplete 없음, Backspace는 이전 칸', () => {
    const done = vi.fn();
    function W() {
      const [v, setV] = useState('');
      return <OtpInput value={v} onChange={setV} onComplete={done} />;
    }
    render(<W />);
    const cells = screen.getAllByRole('textbox') as HTMLInputElement[];
    fireEvent.change(cells[0]!, { target: { value: 'a' } });
    expect(cells[0]!.value).toBe('');
    cells[0]!.focus();
    fireEvent.change(cells[0]!, { target: { value: '1' } });
    expect(document.activeElement).toBe(cells[1]); // 다음 칸으로 넘어간다(이전 값 기준으로 첫 칸에 되돌리지 않음)
    fireEvent.change(cells[1]!, { target: { value: '2' } });
    expect(document.activeElement).toBe(cells[2]);
    cells[5]!.focus();
    expect(document.activeElement).toBe(cells[2]); // 빈 칸을 건너뛰면 첫 빈 칸으로
    // Tab 순서: 첫 빈 칸(2)까지만 — 그 뒤 칸은 빠져 있어 Tab 으로 묶음을 나갈 수 있다
    expect(cells.map((c) => c.tabIndex)).toEqual([0, 0, 0, -1, -1, -1]);
    expect(done).not.toHaveBeenCalled();
    cells[2]!.focus();
    fireEvent.keyDown(cells[2]!, { key: 'Backspace' });
    expect(document.activeElement).toBe(cells[1]);
    expect(cells.map((c) => c.value).join('')).toBe('1');
  });
});

describe('QrCode', () => {
  it('data URL 이미지를 그린다', async () => {
    render(<QrCode text="otpauth://x" alt="QR" toDataUrl={async () => 'data:image/png;base64,AAAA'} />);
    await waitFor(() => expect(screen.getByRole('img', { name: 'QR' }).getAttribute('src')).toContain('data:'));
  });
});
