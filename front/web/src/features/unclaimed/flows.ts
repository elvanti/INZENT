// 미청구 설계사 흐름. 제출본(엔진 입력)과 결정 묶음은 이 기기에서만 복호화하고, 평문은 화면 상태(메모리)에만 둔다.
import { errorOf } from '../../platform/api/errors';
import { selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { openEncryptedFile, uploadEncryptedFile } from '../claims';
import { unclaimedApi } from './api';
import type { HiraHistory } from '@inzent/shared';
import { hiraHistoryOf, type UnclaimedSubmission } from './model/customerFlow';
import {
  applyChanges,
  emptyDecisions,
  parseDecisions,
  type DecisionChanges,
  type DecisionSet,
  type PolicyEndChanges,
} from './model/decisions';

const NO_KEY = '이 기기의 암호 키가 없어 결정을 저장할 수 없습니다. 보안 설정에서 기기를 등록해 주세요.';
const decode = (b: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(b));

/** 고객이 제출한 엔진 입력(링크 발급자 기기 키로 암호화됨)을 이 기기에서 푼다 */
export function loadSubmission(fileId: string): Flow<UnclaimedSubmission> {
  return async (dispatch) => decode(await dispatch(openEncryptedFile(fileId))) as UnclaimedSubmission;
}

/** 고지의무 화면용 링크 조회 결과: 없음 / 옛 제출본(처방·5년 없음) / 심평원 이력 */
export type LinkHira =
  { kind: 'none' } | { kind: 'old' } | { kind: 'ok'; history: HiraHistory; range: { from: string; to: string } };

/** 고객의 가장 최근 제출본에서 심평원 이력을 꺼낸다(spec §10). 이 기기에서 풀고 평문은 메모리에만 둔다 */
export function loadLinkHira(customerId: string): Flow<LinkHira> {
  return async (dispatch) => {
    const links = await dispatch(
      unclaimedApi.endpoints.listUnclaimedLinks.initiate({ id: customerId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const fileId = links.items.find((l) => l.status === 'submitted' && l.inputFileId)?.inputFileId;
    if (!fileId) return { kind: 'none' };
    const sub = await dispatch(loadSubmission(fileId));
    const history = hiraHistoryOf(sub);
    return history && sub.version !== 1 ? { kind: 'ok', history, range: sub.medical.range } : { kind: 'old' };
  };
}

export interface SavedDecisions {
  set: DecisionSet;
  version: number;
}

export function loadDecisions(customerId: string): Flow<SavedDecisions> {
  return async (dispatch) => {
    const r = await dispatch(
      unclaimedApi.endpoints.getUnclaimedDecisions.initiate(
        { id: customerId },
        { subscribe: false, forceRefetch: true },
      ),
    ).unwrap();
    if (!r.fileId) return { set: emptyDecisions(), version: r.version };
    return { set: parseDecisions(decode(await dispatch(openEncryptedFile(r.fileId)))), version: r.version };
  };
}

/**
 * 결정 바꾸기: 새 묶음 파일을 암호화해 올린 뒤 version 비교로 참조를 바꾼다.
 * 다른 탭이 먼저 바꿨으면(409) 서버 묶음을 다시 읽어 내 변경을 얹고 한 번 더 한다(key 단위, 내 변경 우선).
 */
export function saveDecisions(
  customerId: string,
  base: SavedDecisions,
  changes: DecisionChanges,
  ends: PolicyEndChanges = {},
): Flow<SavedDecisions> {
  return async (dispatch, getState) => {
    const me = selectSession(getState()).me!;
    const write = async (set: DecisionSet, version: number): Promise<SavedDecisions> => {
      const bytes = new TextEncoder().encode(JSON.stringify(set));
      const fileId = await dispatch(
        uploadEncryptedFile(me.user.id, 'unclaimed_decisions', 'application/json', bytes, NO_KEY),
      );
      const r = await dispatch(
        unclaimedApi.endpoints.putUnclaimedDecisions.initiate(
          { id: customerId, body: { fileId, version } },
          { track: false },
        ),
      ).unwrap();
      return { set, version: r.version };
    };
    try {
      return await write(applyChanges(base.set, changes, ends), base.version);
    } catch (e) {
      if (errorOf(e).status !== 409) throw e;
      const fresh = await dispatch(loadDecisions(customerId));
      return write(applyChanges(fresh.set, changes, ends), fresh.version);
    }
  };
}
