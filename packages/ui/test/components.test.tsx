// @vitest-environment jsdom
import './setup';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppHeader, Badge, Button, Checkbox, Dialog, Field, Notice, RadioGroup, REVEAL_MS, Select, SensitiveField, MaskedText, TextField, Textarea, ToastProvider, useToast, TOAST_MAX } from '../src';
import { CloseIcon } from '../src/icons';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
async function noAxeViolations(el: Element = document.body) {
  const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}

describe('Button', () => {
  it('variant 4 × size 2의 data 속성, type 기본 button', async () => {
    for (const v of ['primary', 'secondary', 'ghost', 'danger'] as const)
      for (const s of ['md', 'lg'] as const) {
        render(<Button variant={v} size={s}>{`${v}-${s}`}</Button>);
        const b = screen.getByRole('button', { name: `${v}-${s}` });
        expect([b.dataset.variant, b.dataset.size, b.getAttribute('type')]).toEqual([v, s, 'button']);
      }
    await noAxeViolations();
  });
  it('disabled·loading이면 클릭 핸들러가 불리지 않고, aria-busy는 loading에서만', () => {
    const fn = vi.fn();
    render(
      <>
        <Button onClick={fn}>a</Button>
        <Button onClick={fn} disabled>
          b
        </Button>
        <Button onClick={fn} loading>
          c
        </Button>
      </>,
    );
    for (const n of ['a', 'b', 'c']) fireEvent.click(screen.getByRole('button', { name: n }));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'c' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'a' }).hasAttribute('aria-busy')).toBe(false);
    expect(screen.getByRole('button', { name: 'c' }).hasAttribute('data-disabled')).toBe(true);
  });
  it('아이콘 단독 버튼은 aria-label이 없으면 타입 오류', () => {
    // @ts-expect-error aria-label 필수
    const bad = <Button icon={<CloseIcon />} />;
    render(<Button icon={<CloseIcon />} aria-label="닫기" />);
    expect(screen.getByRole('button', { name: '닫기' }).dataset.iconOnly).toBe('');
    expect(bad).toBeTruthy();
  });
});

describe('Field / TextField / Textarea', () => {
  it('라벨 클릭 → 컨트롤 포커스, help·error id가 aria-describedby에, error면 aria-invalid, required면 (필수)', async () => {
    render(<TextField label="이름" required help="실명" error="필수 항목입니다" />);
    const input = screen.getByRole('textbox', { name: /이름/ });
    fireEvent.click(screen.getByText('이름'));
    const ids = input.getAttribute('aria-describedby')!.split(' ');
    expect(ids.map((i) => document.getElementById(i)?.textContent)).toEqual(['실명', '필수 항목입니다']);
    expect([input.getAttribute('aria-invalid'), input.getAttribute('aria-required'), input.dataset.invalid]).toEqual(['true', 'true', '']);
    expect(screen.getByText('(필수)', { exact: false })).toBeTruthy();
    expect(input.getAttribute('autocomplete')).toBe('off');
    await noAxeViolations();
  });
  it('Field render prop, disabled 입력 불가, textarea rows 기본 4', () => {
    render(
      <>
        <Field label="메모">{(c) => <input {...c} />}</Field>
        <TextField label="잠김" disabled />
        <Textarea label="설명" />
      </>,
    );
    expect(screen.getByLabelText('메모').getAttribute('aria-invalid')).toBeNull();
    expect((screen.getByLabelText('잠김') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByLabelText('설명').getAttribute('rows')).toBe('4');
  });
});

describe('Select', () => {
  it('옵션 렌더, 선택 시 값 문자열로 onValueChange, 라벨 연결과 aria-invalid', async () => {
    const fn = vi.fn();
    render(<Select label="종류" error="골라 주세요" options={[{ value: 'a', label: '손해' }, { value: 'b', label: '생명' }]} onValueChange={fn} />);
    const s = screen.getByRole('combobox', { name: '종류' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['선택', '손해', '생명']);
    fireEvent.change(s, { target: { value: 'b' } });
    expect(fn).toHaveBeenCalledWith('b');
    expect(s.getAttribute('aria-invalid')).toBe('true');
    await noAxeViolations();
  });
});

describe('Checkbox / RadioGroup', () => {
  function Both() {
    const [c, setC] = useState(false);
    const [r, setR] = useState<string>();
    return (
      <>
        <Checkbox checked={c} onCheckedChange={setC} label="가입된 항목만" />
        <RadioGroup legend="사고 유형" value={r} onValueChange={setR} options={[{ value: 'd', label: '질병' }, { value: 'i', label: '상해' }]} />
      </>
    );
  }
  it('라벨 텍스트 클릭으로 토글, data-state와 체크 아이콘, 라디오 선택', async () => {
    render(<Both />);
    const box = screen.getByRole('checkbox', { name: '가입된 항목만' });
    fireEvent.click(screen.getByText('가입된 항목만'));
    expect(box.dataset.state).toBe('checked');
    expect(box.querySelector('svg')).not.toBeNull();
    fireEvent.click(screen.getByText('상해'));
    expect(screen.getByRole('radio', { name: '상해' }).dataset.state).toBe('checked');
    expect(screen.getByRole('radiogroup', { name: '사고 유형' })).toBeTruthy();
    await noAxeViolations();
  });
  it('RadioGroup은 legend가 없으면 타입 오류', () => {
    // @ts-expect-error legend 필수
    const bad = <RadioGroup value="a" onValueChange={() => undefined} options={[]} />;
    expect(bad).toBeTruthy();
  });
});

describe('Badge / Notice', () => {
  it('tone별 data-tone, Notice 기본 role=note·아이콘 aria-hidden', async () => {
    for (const t of ['neutral', 'info', 'success', 'warning', 'danger'] as const) render(<Badge tone={t}>{t}</Badge>);
    expect(['neutral', 'info', 'success', 'warning', 'danger'].map((t) => screen.getByText(t).dataset.tone)).toEqual(['neutral', 'info', 'success', 'warning', 'danger']);
    render(<Notice tone="warning">저장되지 않습니다</Notice>);
    const n = screen.getByRole('note');
    expect(n.dataset.tone).toBe('warning');
    expect(n.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    await noAxeViolations();
  });
});

describe('SensitiveField', () => {
  const SECRET = '1234567';
  function Rrn({ onValue }: { onValue?: (v: string) => void }) {
    const [v, setV] = useState('');
    return (
      <SensitiveField
        kind="rrn"
        label="주민등록번호"
        value={v}
        onChange={(x) => {
          setV(x);
          onValue?.(x);
        }}
      />
    );
  }
  it('rrn: 앞 6자리 평문·뒤 7자리 password, 숫자만, 6자리 후 뒷자리로 포커스, onChange는 13자리', async () => {
    const got: string[] = [];
    render(<Rrn onValue={(v) => got.push(v)} />);
    const front = screen.getByLabelText('주민등록번호 앞 6자리') as HTMLInputElement;
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    expect([front.type, back.type]).toEqual(['text', 'password']);
    fireEvent.change(front, { target: { value: '90a0101' } });
    expect(document.activeElement).toBe(back);
    fireEvent.change(back, { target: { value: SECRET } });
    expect(got.at(-1)).toBe(`900101${SECRET}`);
    expect(screen.getByRole('group', { name: '주민등록번호' })).toBeTruthy();
    await noAxeViolations();
  });
  it('보기 → 평문·aria-pressed, blur·10초 후 다시 가림, 가리기 버튼은 blur로 되살아나지 않음', () => {
    vi.useFakeTimers();
    render(<Rrn />);
    const back = screen.getByLabelText('주민등록번호 뒤 7자리') as HTMLInputElement;
    const btn = screen.getByRole('button', { name: '보기' });
    fireEvent.click(btn);
    expect([back.type, btn.getAttribute('aria-pressed')]).toEqual(['text', 'true']);
    act(() => vi.advanceTimersByTime(REVEAL_MS));
    expect(back.type).toBe('password');
    fireEvent.click(btn);
    fireEvent.blur(back, { relatedTarget: document.body });
    expect(back.type).toBe('password');
    fireEvent.click(btn);
    fireEvent.blur(back, { relatedTarget: btn });
    fireEvent.click(btn);
    expect(back.type).toBe('password');
  });
  it('값이 console·storage·fetch·aria-label·title에 쓰이지 않는다', () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(Storage.prototype, 'setItem')];
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    render(<Rrn />);
    fireEvent.change(screen.getByLabelText('주민등록번호 앞 6자리'), { target: { value: '900101' } });
    fireEvent.change(screen.getByLabelText('주민등록번호 뒤 7자리'), { target: { value: SECRET } });
    fireEvent.click(screen.getByRole('button', { name: '보기' }));
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(SECRET);
    expect(f).not.toHaveBeenCalled();
    for (const el of document.querySelectorAll('[aria-label],[title]')) expect(`${el.getAttribute('aria-label')}${el.getAttribute('title')}`).not.toContain(SECRET);
    vi.unstubAllGlobals();
  });
  it('text: 기본 password·data-masked, MaskedText는 받은 문자열만 표시', () => {
    function T() {
      const [v, setV] = useState('');
      return <SensitiveField kind="text" label="계좌" value={v} onChange={setV} />;
    }
    render(
      <>
        <T />
        <span id="pv">미리보기</span>
        <MaskedText labelledBy="pv" multiline>
          900101-*******
        </MaskedText>
      </>,
    );
    const i = screen.getByLabelText('계좌') as HTMLInputElement;
    expect([i.type, i.dataset.masked]).toEqual(['password', 'true']);
    expect(screen.getByText('900101-*******').textContent).not.toContain(SECRET);
  });
});

describe('AppHeader', () => {
  it('주 메뉴 nav, 활성 항목 aria-current=page + data-state=active, Tab 순서 brand → 내비 → actions', async () => {
    const items = [
      { to: '/', label: '홈', end: true },
      { to: '/customers', label: '고객' },
    ];
    render(
      <AppHeader
        brand={<a href="/">bozone</a>}
        items={items}
        isActive={(i) => i.to === '/customers'}
        renderLink={(i, p) => (
          <a href={i.to} {...p}>
            {p.children}
          </a>
        )}
        actions={<Button variant="ghost">로그아웃</Button>}
      />,
    );
    const nav = screen.getByRole('navigation', { name: '주 메뉴' });
    const active = screen.getByRole('link', { name: '고객' });
    expect([active.getAttribute('aria-current'), active.dataset.state]).toEqual(['page', 'active']);
    expect(screen.getByRole('link', { name: '홈' }).dataset.state).toBe('inactive');
    expect([...document.querySelectorAll('a,button')].map((e) => e.textContent)).toEqual(['bozone', '홈', '고객', '로그아웃']);
    expect(nav).toBeTruthy();
    await noAxeViolations();
  });
});

describe('Dialog', () => {
  function D() {
    const [open, setOpen] = useState(false);
    const cancel = useRef<HTMLButtonElement>(null);
    return (
      <>
        <Button onClick={() => setOpen(true)}>열기</Button>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="고객 삭제"
          description="되돌릴 수 없습니다"
          initialFocus={cancel}
          footer={
            <>
              <Button variant="danger">삭제</Button>
              <Button ref={cancel} variant="secondary" onClick={() => setOpen(false)}>
                취소
              </Button>
            </>
          }
        />
      </>
    );
  }
  it('role=dialog + 제목 연결, 기본 포커스 취소, ESC로 닫히고 트리거로 포커스 복귀, 닫기 버튼', async () => {
    render(<D />);
    const trigger = screen.getByRole('button', { name: '열기' });
    trigger.focus();
    fireEvent.click(trigger);
    const dlg = screen.getByRole('dialog', { name: '고객 삭제' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '취소' }));
    expect(screen.getByRole('button', { name: '닫기' })).toBeTruthy();
    await noAxeViolations(dlg);
    fireEvent.keyDown(dlg, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger)); // Radix는 닫힌 뒤 setTimeout(0)에서 포커스를 돌린다
  });
});

describe('Toast', () => {
  function T() {
    const { show } = useToast();
    return (
      <>
        <Button onClick={() => show({ tone: 'success', title: '저장했습니다' })}>ok</Button>
        <Button onClick={() => show({ tone: 'danger', title: '실패했습니다' })}>err</Button>
        {[1, 2, 3, 4].map((n) => (
          <Button key={n} onClick={() => show({ title: `알림${n}` })}>{`n${n}`}</Button>
        ))}
      </>
    );
  }
  it('show → 제목 노출, 기본 시간 뒤 사라짐, 최대 3개, 닫기 버튼', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <T />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
    expect(screen.getAllByText('저장했습니다').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: '닫기' })).toHaveLength(1);
    act(() => vi.advanceTimersByTime(5100));
    expect(screen.queryAllByText('저장했습니다').filter((e) => e.closest('li'))).toHaveLength(0);
    for (const n of [1, 2, 3, 4]) fireEvent.click(screen.getByRole('button', { name: `n${n}` }));
    const shown = [1, 2, 3, 4].filter((n) => screen.queryAllByText(`알림${n}`).some((e) => e.closest('li')));
    expect(shown).toEqual([2, 3, 4]);
    expect(shown.length).toBe(TOAST_MAX);
  });
  it('danger는 foreground(assertive 알림), 8초 유지', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <T />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'err' }));
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.queryAllByText('실패했습니다').some((e) => e.closest('li'))).toBe(true);
    act(() => vi.advanceTimersByTime(2100));
    expect(screen.queryAllByText('실패했습니다').some((e) => e.closest('li'))).toBe(false);
  });
});
