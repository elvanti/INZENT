// 재래핑 배치 반복(D-053 T1-3, N29 요건 2: 중단 후 재개). UI·store·전송 비의존: 목록·제출·step-up은 포트로 받는다.
// - 서버 목록(listEnrollmentRewrap)은 "새 기기 래핑본이 아직 없는 DEK"만 id 순으로 준다. 그래서 재개 = 처음부터 다시 돌기(누락 목록부터).
//   이 기기로 풀 수 없는 DEK(N1)는 계속 목록에 남으므로 커서(nextAfter)로 지나가며 모은다. 모은 것은 'incomplete'로 돌려주고, 호출자가
//   사람의 확인을 받아 건너뛰기(복구 불가 표식 + 재입력 표시, D-055)를 한 뒤 다시 돌린다(표식된 DEK는 서버 목록에서 빠진다).
// - 403 mfa_required(최근 MFA 5분 경과): stepUp() 뒤 같은 요청을 다시. 거절되면 'paused'(mfa)로 멈춘다.
// - 503 retry(40P01·40001, 트랜잭션 롤백): 잠깐 뒤 같은 요청을 다시(제출은 서버가 멱등, 건너뛴 수는 skipped).
// - 페이지마다 새 기기 공개키 지문을 사람이 대조한 값과 다시 비교한다(서버가 중간에 다른 키를 내밀면 중단).
// - 처음 진행인데 옮길 수 있는 키가 있었고(confirm의 rewrapTotal > 풀 수 없는 수) 내가 낸 래핑본이 0이면 이상 신호로 활성화하지 않는다
//   (T1-4 S3: 누군가 먼저 채움). 풀 수 없는 키가 있어도 이 판정이 먼저다(건너뛰기로 S3를 덮지 않게).
import { RecoveryStop, withRecovery, type Recovery } from '../../api/recovery';
import { fingerprintOf, rewrapForNewDevice, type NewDeviceKey, type RewrapItem, type RewrapOut } from './crypto';

export interface RewrapPage {
  newDevice: NewDeviceKey;
  items: RewrapItem[];
  nextAfter: string | null;
}
export interface RewrapSubmitted {
  rewrapDone: number;
  rewrapTotal: number | null;
  skipped: number;
}
export interface RewrapPort extends Recovery {
  listPage(after: string | undefined): Promise<RewrapPage>;
  submit(wraps: RewrapOut[]): Promise<RewrapSubmitted>;
}
export interface RewrapProgress {
  done: number;
  total: number | null;
  skipped: number;
  unrecoverable: number;
}
export type RewrapResult =
  /** 누락 0: 활성화할 수 있다. skippedUnexpected = 처음 진행인데(재개·재시도 아님) 이미 올라간 래핑본이 있었다(이상 신호) */
  | { kind: 'complete'; progress: RewrapProgress; skippedUnexpected: boolean }
  /** 처음 진행인데 옮길 키가 있었는데도 내가 낸 래핑본이 0(누군가 먼저 채웠다). 활성화하지 말고 등록을 취소해야 한다(T1-4 S3) */
  | { kind: 'suspicious'; progress: RewrapProgress }
  /** 이 기기로 풀 수 없는 DEK가 남아 활성화가 막힌다(N1). 사람이 확인하면 건너뛰기(D-055) 뒤 다시 돌린다 */
  | { kind: 'incomplete'; progress: RewrapProgress; unrecoverable: string[] }
  /** 중단(재인증 거절·서버 혼잡·사용자 중단). 같은 등록으로 다시 부르면 남은 것부터 이어 간다 */
  /** sent: 래핑본 보내기를 한 번이라도 시도했다(응답을 못 받아도 서버에 들어갔을 수 있다) */
  | { kind: 'paused'; reason: 'mfa' | 'retry' | 'aborted'; progress: RewrapProgress; sent: boolean };

/** 목록의 새 기기(id·공개키 지문)가 사람이 확인한 것과 다르다. 이어 가면 안 되는 종료 상태다(등록 취소 안내, 검토 L2) */
export class FingerprintMismatch extends Error {
  constructor() {
    super(
      '새 기기의 키가 확인한 지문과 다릅니다. 재래핑을 중단했습니다. 이 등록은 취소하고 새 기기에서 다시 요청해 주세요.',
    );
    this.name = 'FingerprintMismatch';
  }
}

/**
 * 승인 기기의 재래핑 한 바퀴. expected는 사람이 두 화면에서 대조한 새 기기(id·지문)다.
 * resumed: 이미 일부를 올린 등록을 이어 가는 중인가(skipped를 정상으로 본다).
 * expectedTotal: 처음 진행일 때 confirm 응답의 rewrapTotal(옮겨야 할 DEK 수). 재개면 모른다.
 */
export async function runRewrap(
  userId: string,
  expected: { fingerprint: string; deviceId: string },
  port: RewrapPort,
  opts: {
    resumed: boolean;
    expectedTotal?: number;
    onProgress?: (p: RewrapProgress) => void;
    signal?: AbortSignal;
  } = { resumed: false },
): Promise<RewrapResult> {
  const progress: RewrapProgress = { done: 0, total: null, skipped: 0, unrecoverable: 0 };
  const unrecoverable: string[] = [];
  let retried = false;
  let submitted = 0;
  let sent = false;
  let after: string | undefined;
  const fp = expected.fingerprint.toLowerCase();
  const stop = (reason: 'mfa' | 'retry' | 'aborted'): RewrapResult => ({ kind: 'paused', reason, progress, sent });
  try {
    for (;;) {
      if (opts.signal?.aborted) return stop('aborted');
      // 목록 받기 재시도는 '내가 보낸 것이 남과 겹침'의 근거가 아니다 — 보내기 재시도만 retried 로 센다
      const page = await withRecovery(() => port.listPage(after), port);
      if (page.newDevice.id !== expected.deviceId || (await fingerprintOf(page.newDevice.publicKey)) !== fp)
        throw new FingerprintMismatch();
      const { wraps, unrecoverable: bad } = await rewrapForNewDevice(userId, page.newDevice, page.items);
      unrecoverable.push(...bad);
      progress.unrecoverable = unrecoverable.length;
      if (wraps.length > 0) {
        if (opts.signal?.aborted) return stop('aborted');
        const r = await withRecovery(
          () => ((sent = true), port.submit(wraps)),
          port,
          () => (retried = true),
        );
        progress.done = r.rewrapDone;
        progress.total = r.rewrapTotal;
        progress.skipped += r.skipped;
        submitted += wraps.length;
      }
      opts.onProgress?.({ ...progress });
      if (!page.nextAfter) break;
      after = page.nextAfter;
    }
  } catch (e) {
    if (e instanceof RecoveryStop) return stop(e.reason);
    throw e;
  }
  // 마지막 쪽을 보내는 사이 멈춤을 눌렀으면 complete 를 돌려주지 않는다(호출자가 활성화하지 않게)
  if (opts.signal?.aborted) return stop('aborted');
  if (!opts.resumed && (opts.expectedTotal ?? 0) > unrecoverable.length && submitted === 0)
    return { kind: 'suspicious', progress };
  if (unrecoverable.length > 0) return { kind: 'incomplete', progress, unrecoverable };
  return { kind: 'complete', progress, skippedUnexpected: progress.skipped > 0 && !opts.resumed && !retried };
}
