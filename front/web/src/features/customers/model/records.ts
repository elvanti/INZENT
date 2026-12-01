// 고객 부가 기록(TASK-043·047 서버)의 화면 규칙. 가족 관계 코드는 생성 타입의 부분 집합이다.
import type { RelationCode } from './types';

/** 고객 화면에서 고르는 관계(2026-11-26 사용자 지시). 예전 세부 코드(부·모 등)로 저장된 관계는 그대로 보인다 */
export const RELATION_CODES: readonly RelationCode[] = ['가족', '지인', '소개', '기타'];
