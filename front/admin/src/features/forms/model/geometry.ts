// 배치 칸 → 그 쪽 위 사각형(pt, 왼쪽 아래 원점). 실제로 찍히는 글자 크기·줄바꿈은 @inzent/pdf renderOverlay 가 정한다 — 여기는 위치 확인용 근사.
import type { FieldMapItem } from './types';

export interface Box {
  /** fieldMap 순번 */
  index: number;
  kind: FieldMapItem['kind'];
  page: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const TEXT_SIZE = 10;
const TABLE_CELL_W = 28;

export function boxesOf(item: FieldMapItem, index: number): Box[] {
  const size = item.size ?? TEXT_SIZE;
  const page = item.page;
  const kind = item.kind;
  if (item.kind === 'table') {
    const out: Box[] = [];
    for (const y of item.rows ?? [])
      for (const c of item.columns ?? [])
        out.push({ index, kind, page, x1: c.x, y1: y - size * 0.25, x2: c.x + (c.w ?? TABLE_CELL_W), y2: y + size });
    return out;
  }
  const x = item.x ?? 0;
  const y = item.y ?? 0;
  if (item.kind === 'check') return [{ index, kind, page, x1: x, y1: y, x2: x + size, y2: y + size }];
  if (item.kind === 'signature')
    return [{ index, kind, page, x1: x, y1: y, x2: x + (item.w ?? 60), y2: y + size * 2.5 }];
  return [{ index, kind, page, x1: x, y1: y - size * 0.25, x2: x + (item.w ?? size * 8), y2: y + size }];
}
