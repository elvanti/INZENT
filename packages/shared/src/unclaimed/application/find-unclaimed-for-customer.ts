// 포트에서 자료를 모아 domain 의 findUnclaimed 에 넘기는 유스케이스. 출처 오류는 감싸지 않고 올린다.
import { findUnclaimed } from '../domain/find.js';
import type { UnclaimedResult } from '../domain/types.js';
import type { UnclaimedSources } from './ports.js';

export async function findUnclaimedForCustomer(sources: UnclaimedSources, today: string): Promise<UnclaimedResult> {
  const [medical, policies, payments, history] = await Promise.all([
    Promise.all(sources.medical.map((m) => m.load())),
    sources.policies.load(),
    sources.payments ? sources.payments.load() : Promise.resolve(null),
    sources.history.load(),
  ]);
  return findUnclaimed({
    today,
    // 어댑터가 진료 id 를 내용으로 만들어 출처가 겹쳐도 같은 진료는 id 가 같고, domain 의 dedupeVisits 가 합친다.
    visits: medical.flatMap((m) => m.visits),
    procedures: medical.flatMap((m) => m.procedures),
    policies,
    payments,
    priorClaims: history.priorClaims,
    dismissedKeys: history.dismissedKeys,
  });
}
