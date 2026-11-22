// 고객 부가 기록(TASK-043·047 서버)의 화면 규칙. 가족 관계 코드는 생성 타입의 부분 집합이다.
import type { RelationCode } from './types';

export const RELATION_CODES: readonly RelationCode[] = ['배우자', '부', '모', '부모', '자녀', '형제자매', '기타'];
