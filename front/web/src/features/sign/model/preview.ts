import type { OpenResult } from '../api';

/** 서명할 때 보여 준 내용(증빙 해시의 원문). 가린 이름·보험사·역할·만료 */
export const previewText = (o: OpenResult) =>
  `INZENT 비대면 서명\n피보험자 ${o.insuredName}\n보험사 ${o.insurers.join(', ')}\n서명 ${o.roles.join(', ')}\n만료 ${o.expiresAt}`;
