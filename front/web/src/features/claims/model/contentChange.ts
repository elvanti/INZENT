// 청구 내용 변경 판정(UI 비의존, D-054): draft에서 서명을 받은 뒤 서명 대상 내용이 바뀌면 DB가 서명을 무효 표시한다(0023·0024).
// 화면은 저장 전에 "서명 N건이 무효가 됩니다"를 확인받으려고 이 판정을 쓴다. 거짓 양성은 확인 문구만 영향(검토 L3),
// 거짓 음성을 막으려고 서명·링크 수는 저장 직전에 다시 받고 못 받으면 "있을 수 있음"으로 본다(검토 M1).
import type { Values } from './formState';
import { encodeSensitiveValues } from './sensitiveValues';
import type { ClaimContent, ClaimDetail } from './types';

/**
 * 화면의 비민감 내용이 불러온 청구와 다른가(0024 대상 열 중 이 화면이 고치는 것만).
 * savedMinor: 불러올 때의 미성년 여부. 미성년 여부만 바꿔도 서버가 조건(visible_when)에 따라 values 를 다시 걸러
 * 저장 내용이 바뀔 수 있으므로 바뀜으로 본다(저장 전 서명 무효 확인을 거치게)
 */
export function claimContentChanged(content: ClaimContent, saved: ClaimDetail, savedMinor?: boolean): boolean {
  return (
    (savedMinor !== undefined && content.insuredIsMinor !== undefined && content.insuredIsMinor !== savedMinor) ||
    content.signMode !== saved.signMode ||
    (content.insuredCustomerId ?? null) !== saved.insuredCustomerId ||
    content.insuredName !== saved.insuredName ||
    (content.accidentType ?? null) !== saved.accidentType ||
    (content.accidentDate ?? null) !== saved.accidentDate ||
    encodeSensitiveValues((content.values ?? {}) as Values) !== encodeSensitiveValues(saved.values as Values)
  );
}

/** 저장 영향(저장 직전에 다시 받은 값). null = 확인하지 못함(요청 실패) → 보수적으로 "있을 수 있음" */
export interface SaveImpact {
  signatures: number | null;
  openLinks: number | null;
}

/**
 * 저장 전 확인 문구(검토 M1·M2·L1). null이면 확인 없이 저장한다.
 * - 서명: 민감 값(0023 commitment) 또는 비민감 내용(0024)이 바뀌면 살아 있는 서명이 무효가 된다.
 * - 서명 링크: 비민감 내용이 바뀔 때만 열린 서명 요청(pending·opened)이 회수된다(0024. 민감 값만 바뀐 경로는 회수하지 않음, D-054 L2).
 * - 재입력: 이 기기에서 못 연 민감 값을 새 값으로 통째로 대체한다(다른 기기에서 열 수 있던 값도 사라짐).
 * resign = 서명을 다시 받아야 할 수 있음(확인 버튼 문구).
 */
export function saveConfirmation(
  c: { sensitiveChanged: boolean; contentChanged: boolean; reentry: boolean },
  impact: SaveImpact,
): { title: string; lines: string[]; resign: boolean } | null {
  const lines: string[] = [];
  let title: string | null = null;
  const sigs = c.sensitiveChanged || c.contentChanged ? impact.signatures : 0;
  if (sigs === null) {
    title = '서명 상태를 확인하지 못했습니다';
    lines.push('이미 받은 서명이 있다면 무효가 되어 다시 받아야 합니다.');
  } else if (sigs > 0) {
    // 비민감만 바뀌었으면 서버가 정규화한 결과가 같아 무효가 아닐 수 있다(검토 L3). 실제 건수는 저장 응답 effects로 알린다
    title = c.sensitiveChanged ? `받은 서명 ${sigs}건이 무효가 됩니다` : `받은 서명 ${sigs}건이 무효가 될 수 있습니다`;
    lines.push(
      c.sensitiveChanged
        ? `청구 내용(민감 항목 포함)이 바뀌어 받은 서명 ${sigs}건이 무효가 되고 다시 받아야 합니다.`
        : `청구 내용이 바뀌면 받은 서명 ${sigs}건이 무효가 되고 다시 받아야 합니다.`,
    );
  }
  const links = c.contentChanged ? impact.openLinks : 0;
  if (links === null) {
    title ??= '서명 링크 상태를 확인하지 못했습니다';
    lines.push('고객에게 보낸 서명 링크가 있다면 함께 취소됩니다.');
  } else if (links > 0) {
    title ??= `보낸 서명 링크 ${links}건이 취소됩니다`;
    lines.push(`고객에게 보낸 서명 링크 ${links}건도 취소됩니다.`);
  }
  if (c.reentry && c.sensitiveChanged) {
    title ??= '저장된 민감 항목을 대체합니다';
    lines.push(
      '저장된 민감 항목 전체를 새로 입력한 값으로 대체합니다. 다른 기기에서 열 수 있었던 기존 값도 사라지며 되돌릴 수 없습니다.',
    );
  }
  return title ? { title, lines, resign: sigs !== 0 } : null;
}
