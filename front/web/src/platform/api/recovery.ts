// HTTP 요청 복구 도우미(D-053 T1-3, 검토 L5로 platform/keystore/enroll에서 이동). UI·store·전송 비의존.
// - 403 mfa_required(최근 MFA 5분 경과): 호출자가 준 stepUp()으로 재인증 뒤 같은 요청을 다시. 거절되면 RecoveryStop('mfa').
// - 503 retry(40P01·40001, 서버 트랜잭션 롤백): 잠깐 뒤 같은 요청을 다시(최대 3회), 계속되면 RecoveryStop('retry').
// 같은 요청을 다시 보내도 안전한(멱등·롤백된) 호출에만 쓴다.
/** RTK Query·fetch 오류에서 HTTP 상태·서버 오류 코드만 꺼낸다({ status, data: { error: { code } } }) */
function httpErrorOf(e: unknown): { status: number; code: string } | null {
  const x = e as { status?: unknown; data?: { error?: { code?: unknown } } | null } | null;
  if (!x || typeof x.status !== 'number') return null;
  const code = x.data?.error?.code;
  return { status: x.status, code: typeof code === 'string' ? code : '' };
}

export interface Recovery {
  /** 403 mfa_required일 때: 재인증(TOTP) 후 true면 같은 요청을 다시 보낸다 */
  stepUp: (opts?: { force?: boolean }) => Promise<boolean>;
  /** 503 retry 재시도 대기(테스트에서 바꿔 끼운다) */
  sleep?: (ms: number) => Promise<void>;
  /** 503 retry 재시도 횟수(기본 3) */
  maxRetries?: number;
}

export class RecoveryStop extends Error {
  constructor(readonly reason: 'mfa' | 'retry') {
    super(
      reason === 'mfa'
        ? '본인 확인(2단계 인증)이 필요합니다. 확인한 뒤 이어서 진행해 주세요.'
        : '서버가 잠시 바쁩니다. 잠시 뒤 이어서 진행해 주세요.',
    );
    this.name = 'RecoveryStop';
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** 503 retry 대기 단위(ms, n번째 재시도는 n배). 테스트에서 줄인다 */
export const retryDelay = { ms: 1000 };

/** 한 요청을 mfa_required(step-up 후 재시도)·503 retry(대기 후 재시도)에서 복구한다. 복구할 수 없으면 RecoveryStop, 그 밖의 오류는 그대로 */
export async function withRecovery<T>(op: () => Promise<T>, rec: Recovery, onRetry?: () => void): Promise<T> {
  const sleep = rec.sleep ?? defaultSleep;
  const max = rec.maxRetries ?? 3;
  let retries = 0;
  for (;;) {
    try {
      return await op();
    } catch (e) {
      const h = httpErrorOf(e);
      if (h?.status === 403 && h.code === 'mfa_required') {
        // 서버가 거절했으니 로컬 시계 판단(신선함)과 상관없이 재인증한다(아니면 같은 요청을 거절당한 채로 되풀이한다)
        if (!(await rec.stepUp({ force: true }))) throw new RecoveryStop('mfa');
        continue;
      }
      if (h?.status === 503 && h.code === 'retry') {
        if (retries >= max) throw new RecoveryStop('retry');
        retries += 1;
        onRetry?.();
        await sleep(retryDelay.ms * retries);
        continue;
      }
      throw e;
    }
  }
}
