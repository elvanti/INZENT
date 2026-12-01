// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../src/otp-input';
import { QrCode } from '../src/qr-code';
import { RrnInput } from '../src/rrn-input';
import { useState } from 'react';

afterEach(cleanup);

describe('RrnInput', () => {
  const analyze = (f: string, b: string) => ({ valid: f.length === 6 && b.length === 7, warning: null });
  it('뒷자리 기본 가림, 토글로 보기, 포커스 이탈 시 재가림, onChange 형태', () => {
    const fn = vi.fn();
    render(<RrnInput label="주민번호" analyze={analyze} onChange={fn} />);
    const front = screen.getByLabelText('주민등록번호 앞 6자리');
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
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
    fireEvent.change(cells[0]!, { target: { value: '1' } });
    fireEvent.change(cells[1]!, { target: { value: '2' } });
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
