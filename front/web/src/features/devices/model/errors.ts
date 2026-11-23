// 기기 추가·폐기 오류 코드 → 화면 안내(D-053 T1-3). UI 비의존. 서버 문구 대신 다음 행동을 알려 주는 문구가 필요한 코드만 덮어쓴다.
export type EnrollErrorAction = 'rerequest' | 'totp' | 'key_loss' | 'none';

export interface EnrollErrorView {
  message: string;
  /** 다음 행동: 새 기기에서 새 키로 다시 요청, 2단계 인증 등록, 분실 선언 화면 */
  action: EnrollErrorAction;
}

const MAP: Record<string, EnrollErrorView> = {
  approver_proof_invalid: {
    message:
      '승인 확인 값이 맞지 않아 이 등록은 취소되었습니다. 새 기기에서 다시 요청해 주세요(새 키로 다시 만듭니다).',
    action: 'rerequest',
  },
  enroll_locked: {
    message: '코드를 5번 틀려 이 등록이 잠겼습니다. 새 기기에서 다시 요청해 주세요(새 키로 다시 만듭니다).',
    action: 'rerequest',
  },
  enroll_expired: {
    message: '등록 시간(10분)이 지났습니다. 새 기기에서 다시 요청해 주세요(새 키로 다시 만듭니다).',
    action: 'rerequest',
  },
  no_pending_enrollment: {
    message: '진행 중인 기기 등록 요청이 없습니다. 새 기기에서 먼저 등록을 요청해 주세요.',
    action: 'rerequest',
  },
  fingerprint_mismatch: {
    message: '지문이 서버에 등록된 새 기기 키와 다릅니다. 승인하지 말고 새 기기에서 다시 요청해 주세요.',
    action: 'rerequest',
  },
  // 활성화 직전에 옮기지 않은 키가 남았다(그 사이 새로 생긴 키 등). 화면은 재래핑을 다시 돌린다(풀 수 없는 키는 D-055 확인 단계로)
  rewrap_incomplete: {
    message: '새 기기로 옮기지 않은 암호 키가 남아 있습니다. 이어서 진행해 남은 키를 옮겨 주세요.',
    action: 'none',
  },
  // D-055: 다른 기기가 그 키를 열 수 있을 수 있어 건너뛰지 않았다. 그 기기가 이 등록에서 증인으로 확인한다 — 열 수 없는 키는 알리고,
  // 열 수 있는 키는 새 기기로 옮긴다(D053-M3a). 기기 폐기는 그 기기를 쓸 수 없을 때의 최후 수단(되돌릴 수 없음)
  other_device_can_open: {
    message:
      '이 기기로 열 수 없는 키를 다른 기기가 가지고 있습니다. 그 기기의 [보안 > 내 기기 > 열 수 없는 키 확인]에서 확인해 주세요. 그 기기는 열 수 없는 키를 알리고, 열 수 있는 키는 새 기기 지문을 대조한 뒤 새 기기로 옮깁니다. 그다음 여기서 다시 시도해 주세요. 그 기기를 더 쓸 수 없을 때(분실·고장)만 [보안 > 내 기기]에서 그 기기(이 키를 가진 다른 기기)를 폐기하세요. 폐기는 되돌릴 수 없고, 그 기기만 열 수 있던 항목은 다시 입력해야 합니다.',
    action: 'none',
  },
  // 증인 소지 증명 불일치(D-055 재검토 Ib: 폐기 PoP의 device_proof_invalid와 코드 분리)
  witness_proof_invalid: {
    message: '증인 확인 값이 맞지 않습니다. [이 기기로 확인]부터 다시 해 주세요.',
    action: 'none',
  },
  witness_not_allowed: {
    message: '이 기기는 확인 기기가 될 수 없습니다. 승인 중인 기기와 새 기기가 아닌 다른 기기에서 확인해 주세요.',
    action: 'none',
  },
  already_rewrapped: {
    message: '이 키는 이미 새 기기로 옮겼습니다. 이어서 진행해 주세요.',
    action: 'none',
  },
  keys_loss_pending: {
    message:
      '키 분실 선언 유예 중이라 기기를 추가할 수 없습니다. 분실 선언을 취소하거나 유예가 끝날 때까지 기다려 주세요.',
    action: 'key_loss',
  },
  no_active_keys: {
    message: '사용 중인 키가 없어(첫 기기 미등록 또는 분실 선언 중) 기기를 추가할 수 없습니다.',
    action: 'key_loss',
  },
  device_limit: { message: '사용 중인 기기는 3대까지입니다. 쓰지 않는 기기를 먼저 폐기해 주세요.', action: 'none' },
  last_device: {
    message: '마지막 기기는 폐기할 수 없습니다. 기기를 모두 잃었다면 분실 선언을 해 주세요.',
    action: 'key_loss',
  },
  approver_proof_required: {
    message:
      '승인한 기기의 확인 값이 맞지 않습니다. 이 등록을 승인한 기기에서 [내 기기]의 진행 중인 승인으로 다시 열어 주세요.',
    action: 'none',
  },
  device_proof_required: {
    message:
      '기기 폐기는 남아 있는 다른 기기에서 확인해야 합니다. 그 기기에서 다시 시도하거나, 쓸 수 있는 기기가 없다면 분실 선언을 해 주세요.',
    action: 'key_loss',
  },
  device_proof_invalid: {
    message: '기기 확인 값이 맞지 않거나 만료되었습니다. 처음부터 다시 시도해 주세요.',
    action: 'none',
  },
  self_revoke: {
    message:
      '지금 쓰고 있는 이 기기는 여기서 폐기할 수 없습니다. 다른 기기에서 폐기하거나, 쓸 수 있는 기기가 없다면 분실 선언을 해 주세요.',
    action: 'key_loss',
  },
  mfa_required: { message: '이 작업은 2단계 인증 확인이 필요합니다.', action: 'totp' },
  device_required: {
    message: '이 세션에 연결된 기기가 없습니다. 등록된 기기에서 다시 로그인해 주세요.',
    action: 'none',
  },
};

/** 오류 코드별 안내. 없는 코드는 서버 문구를 그대로 쓴다 */
export function enrollErrorView(code: string, serverMessage: string): EnrollErrorView {
  return MAP[code] ?? { message: serverMessage, action: 'none' };
}
