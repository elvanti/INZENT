// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBadge } from '../src/atoms/status-badge';
import { ToggleBadgeGroup } from '../src/molecules/toggle-badge-group';
import { InlineNotice } from '../src/molecules/inline-notice';
import { EmptyState } from '../src/molecules/empty-state';
import { DescriptionList } from '../src/molecules/description-list';
import { StepDialog } from '../src/molecules/step-dialog';
import { Stepper } from '../src/atoms/stepper';
import { Tabs } from '../src/molecules/tabs';
import { Badge } from '../src/atoms/badge';

afterEach(cleanup);

describe('UX-16 소형 부품', () => {
  it('Stepper는 지금 단계를 aria-current="step"으로, 지난 단계는 완료로 읽힌다', () => {
    render(<Stepper steps={['가입 방법', '계정', '확인']} current={1} />);
    expect(screen.getByText('2/3 단계')).toBeTruthy();
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-state'))).toEqual(['done', 'current', 'todo']);
    expect(items[1]!.getAttribute('aria-current')).toBe('step');
    expect(items[0]!.textContent).toContain('(완료)');
  });
  it('StatusBadge는 텍스트와 tone을 가진다', () => {
    render(<StatusBadge tone="success">동의 완료</StatusBadge>);
    expect(screen.getByText('동의 완료').getAttribute('data-tone')).toBe('success');
  });
  it('ToggleBadgeGroup은 단일 선택이며 재클릭해도 해제되지 않는다', () => {
    const onChange = vi.fn();
    function H() {
      const [v, setV] = useState<'a' | 'b' | null>('a');
      return (
        <ToggleBadgeGroup
          value={v}
          onChange={(x) => {
            onChange(x);
            setV(x);
          }}
          options={[
            { value: 'a', label: '실손' },
            { value: 'b', label: '운전자' },
          ]}
        />
      );
    }
    render(<H />);
    fireEvent.click(screen.getByText('운전자'));
    expect(onChange).toHaveBeenLastCalledWith('b');
    fireEvent.click(screen.getByText('운전자'));
    expect(screen.getByText('운전자').getAttribute('data-state')).toBe('on');
    expect(screen.getByText('실손').getAttribute('data-state')).toBe('off');
  });
  it('Notice 역할: 기본 note, danger는 alert', () => {
    render(
      <>
        <InlineNotice title="안내">내용</InlineNotice>
        <InlineNotice tone="danger">오류</InlineNotice>
      </>,
    );
    expect(screen.getByRole('note').textContent).toContain('안내');
    expect(screen.getByRole('alert').textContent).toContain('오류');
  });
  it('EmptyState·DescriptionList', () => {
    render(
      <>
        <EmptyState title="고객이 없습니다" action={<button>등록</button>} />
        <DescriptionList items={[{ label: '이름', value: '홍길동' }, { label: '메모', value: '' }]} />
      </>,
    );
    expect(screen.getByText('고객이 없습니다')).toBeTruthy();
    expect(screen.getByText('이름').tagName).toBe('DT');
    expect(screen.getByText('-').tagName).toBe('DD');
  });
  it('StepDialog 단계 이동과 완료', () => {
    const done = vi.fn();
    function H() {
      const [s, setS] = useState(0);
      return (
        <StepDialog
          open
          onOpenChange={() => {}}
          title="제목"
          steps={[
            { label: '하나', content: <p>첫째</p> },
            { label: '둘', content: <p>둘째</p> },
          ]}
          step={s}
          onStepChange={setS}
          onComplete={done}
        />
      );
    }
    render(<H />);
    expect(screen.getByText('첫째')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByText('둘째')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '완료' }));
    expect(done).toHaveBeenCalled();
  });
});

describe('Tabs start·end', () => {
  afterEach(cleanup);
  it('탭 줄 양옆에 내용(고객 머리·단추)을 한 줄로 같이 두고, 탭 동작은 그대로다', () => {
    const onChange = vi.fn();
    render(
      <Tabs
        value="a"
        onValueChange={onChange}
        variant="segmented"
        aria-label="화면"
        start={<h1>홍길동</h1>}
        end={<button type="button">보내기</button>}
        items={[
          { value: 'a', label: '가', content: 'A 내용' },
          { value: 'b', label: '나', content: 'B 내용' },
        ]}
      />,
    );
    const bar = screen.getByRole('tablist', { name: '화면' }).parentElement!;
    expect(bar.contains(screen.getByRole('heading', { name: '홍길동' }))).toBe(true);
    expect(bar.contains(screen.getByRole('button', { name: '보내기' }))).toBe(true);
    expect(screen.getByText('A 내용')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '나' }), { button: 0 });
    expect(onChange).toHaveBeenCalledWith('b');
  });
  it('start·end 가 없으면 탭 줄만(감싸는 줄 없음)', () => {
    render(<Tabs value="a" onValueChange={() => {}} aria-label="탭" items={[{ value: 'a', label: '가', content: 'A' }]} />);
    expect(screen.getByRole('tablist', { name: '탭' }).parentElement!.getAttribute('data-orientation')).toBe('horizontal');
  });
});

describe('Badge brand-subtle', () => {
  afterEach(cleanup);
  it('연파랑 바탕 + 파란 글자 변형을 data-tone 으로 둔다(동의 완료·고객에게 확인)', () => {
    render(<Badge tone="brand-subtle">동의 완료</Badge>);
    expect(screen.getByText('동의 완료').closest('[data-tone]')!.getAttribute('data-tone')).toBe('brand-subtle');
  });
});
