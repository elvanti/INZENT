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
