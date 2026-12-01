import { deriveFromRrn, type RrnDerived } from './normalize.js';

export interface RrnAnalysis {
  /** 앞6·뒤7 숫자가 모두 찼는가. */
  complete: boolean;
  /** 앞6+뒤1 로 날짜·성별이 정해지면 값, 아니면 null. */
  derived: RrnDerived | null;
  /** 체크섬 일치 여부. 13자리가 아니면 null. 외국인번호는 규칙이 달라 경고로만 쓴다. */
  checksumOk: boolean | null;
}

/** 내국인 주민등록번호 체크섬(가중치 2~9,2~5, (11-합%11)%10). 13자리 숫자가 아니면 null. */
export function rrnChecksumOk(front6: string, back7: string): boolean | null {
  const s = front6 + back7;
  if (!/^\d{13}$/.test(s)) return null;
  const w = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];
  const sum = w.reduce((a, x, i) => a + x * Number(s[i]), 0);
  return (11 - (sum % 11)) % 10 === Number(s[12]);
}

/** 화면용 분석. 유효성(날짜)은 derived, 체크섬은 경고 용도(실제 번호 중 예외가 있음). */
export function analyzeRrn(front6: string, back7: string): RrnAnalysis {
  const complete = /^\d{6}$/.test(front6) && /^\d{7}$/.test(back7);
  // 생년월일·성별은 앞 7자리로 정해진다 — 입력 중(뒷자리 일부)에도 돌려준다
  const derivable = /^\d{6}$/.test(front6) && /^\d/.test(back7);
  return {
    complete,
    derived: derivable ? deriveFromRrn(front6, back7.slice(0, 1)) : null,
    checksumOk: rrnChecksumOk(front6, back7),
  };
}
