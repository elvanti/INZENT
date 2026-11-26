// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { PwaUpdateNotice } from '../src/app/PwaUpdateNotice';

afterEach(cleanup);

describe('PWA 업데이트 안내', () => {
  it('대기 중인 SW가 있으면 안내가 보이고, 누르면 업데이트를 호출한다', () => {
    const onUpdate = vi.fn();
    render(<PwaUpdateNotice needRefresh onUpdate={onUpdate} />);
    expect(screen.getByText('새 버전이 있습니다')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
  it('대기 중인 SW가 없으면 아무것도 그리지 않는다', () => {
    render(<PwaUpdateNotice needRefresh={false} onUpdate={() => {}} />);
    expect(screen.queryByText('새 버전이 있습니다')).toBeNull();
  });
});
