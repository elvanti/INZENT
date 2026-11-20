// 이 feature 전용 순수 로직(폼 상태·화면용 변환). 서버와 같은 결과가 필요한 규칙은 engine으로 올린다(ARCHITECTURE.md §6 승격 기준).
import type { __Name__Item } from '../api';

/** 화면 표시용 라벨. I/O 없음. */
export function __camel__Label(item: __Name__Item): string {
  return item.id;
}
