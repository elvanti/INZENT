// 기기 화면 표시용 값(지문 묶음·상태·플랫폼 라벨). UI 비의존.
/** 사람이 두 화면에서 대조하기 쉽게: 64자 hex → 4자씩 16묶음(대문자) */
export function formatFingerprint(fp: string): string[] {
  return (fp.toUpperCase().match(/.{1,4}/g) ?? []).slice(0, 16);
}

export const DEVICE_STATUS_LABEL: Record<string, string> = {
  active: '사용 중',
  pending: '승인 대기',
  revoked: '폐기됨',
};

export const PLATFORM_LABEL: Record<string, string> = {
  browser: '브라우저',
  pwa: '설치한 앱',
  ios_webview: 'iOS 앱',
  android_webview: 'Android 앱',
};

/** 등록 상태(getDeviceEnrollment.status) 안내 */
export const ENROLL_STATUS_LABEL: Record<string, string> = {
  pending: '기존 기기에서 코드를 입력하기를 기다리는 중',
  code_verified: '기존 기기에서 지문을 대조하는 중',
  rewrapping: '기존 기기가 암호 키를 옮기는 중',
  done: '등록 완료',
  expired: '시간 초과로 끝남',
  locked: '코드를 여러 번 틀려 잠김',
  cancelled: '취소됨',
};
export const ENROLL_CLOSED = new Set(['expired', 'locked', 'cancelled']);
