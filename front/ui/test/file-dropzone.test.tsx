// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileDropzone } from '../src/molecules/file-dropzone';

afterEach(cleanup);
const f = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });
const base = { onFilesAdded: vi.fn(), onReorder: vi.fn(), onRemove: vi.fn() };

describe('FileDropzone', () => {
  it('허용 파일만 추가하고 형식·크기·장수 초과는 사유와 함께 거부', () => {
    const onFilesAdded = vi.fn();
    render(<FileDropzone {...base} onFilesAdded={onFilesAdded} items={[]} maxFiles={2} maxBytes={100} />);
    const input = screen.getByTestId('file-dropzone-input');
    fireEvent.change(input, {
      target: {
        files: [f('a.png', 'image/png'), f('b.exe', 'application/x-msdownload'), f('c.pdf', 'application/pdf', 500), f('d.pdf', 'application/pdf'), f('e.pdf', 'application/pdf')],
      },
    });
    expect(onFilesAdded).toHaveBeenCalledWith([expect.objectContaining({ name: 'a.png' }), expect.objectContaining({ name: 'd.pdf' })]);
    const alert = screen.getByRole('alert').textContent!;
    expect(alert).toContain('b.exe: 허용되지 않는 형식');
    expect(alert).toContain('c.pdf: 파일 크기');
    expect(alert).toContain('e.pdf: 최대 2장');
  });

  it('순서 변경(버튼·Alt+화살표)과 삭제, 이미지 썸네일 revoke', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const onReorder = vi.fn();
    const onRemove = vi.fn();
    const items = [
      { id: '1', file: f('a.png', 'image/png'), progress: 40 },
      { id: '2', file: f('b.pdf', 'application/pdf') },
    ];
    const { unmount } = render(<FileDropzone {...base} onReorder={onReorder} onRemove={onRemove} items={items} />);
    fireEvent.click(screen.getByLabelText('b.pdf 위로'));
    expect(onReorder).toHaveBeenCalledWith(1, 0);
    fireEvent.keyDown(screen.getAllByRole('listitem')[0]!, { key: 'ArrowDown', altKey: true });
    expect(onReorder).toHaveBeenCalledWith(0, 1);
    fireEvent.click(screen.getByLabelText('a.png 삭제'));
    expect(onRemove).toHaveBeenCalledWith('1');
    expect(create).toHaveBeenCalledTimes(1);
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('붙여넣기 파일 추가, 같은 이름 거부도 모두 표시', () => {
    const onFilesAdded = vi.fn();
    render(<FileDropzone {...base} onFilesAdded={onFilesAdded} items={[]} />);
    const zone = screen.getByRole('button', { name: /파일 첨부/ });
    fireEvent.paste(zone, { clipboardData: { files: [f('p.png', 'image/png')] } });
    expect(onFilesAdded).toHaveBeenCalledWith([expect.objectContaining({ name: 'p.png' })]);
    fireEvent.paste(zone, { clipboardData: { files: [f('x.exe', 'a/b'), f('x.exe', 'a/b')] } });
    expect(screen.getAllByRole('alert')[0]!.querySelectorAll('li')).toHaveLength(2);
  });
});
