// 유스케이스. 트랜잭션은 요청당 여기 한 곳에서 연다. 다른 서비스를 tx 안에서 호출하지 않는다.
// 분기·반복이 없는 작은 모듈(insurers·health·consents 유형)은 이 파일을 지우고 routes가 repo를 직접 부른다.
// TODO(R30 이전에는 없음): AppError·mapPgError 경로를 확정한다. 예상 위치는 '../../core/errors.js'.
import { AppError, mapPgError } from '../../core/errors.js';
import type { DbRunner } from '../../core/db.js';
import { findById } from './repo.js';
import type { __Name__Dto } from './schemas.js';

export class __Name__Service {
  constructor(private readonly db: DbRunner) {}

  async get(ctx: { tenantId: string; userId: string }, id: string): Promise<__Name__Dto> {
    // 사용 풀(app/crypto)은 서비스가 정한다. 여기서는 app 풀의 tenant tx.
    const row = await this.db
      .tenant(ctx, (tx) => findById(tx, id))
      // 오류 매핑은 트랜잭션 경계(.catch)에서 한다. DEFERRABLE 트리거 오류는 COMMIT에서 나므로 repo 안에서는 못 잡는다.
      .catch(mapPgError);
    if (!row) throw new AppError('NOT_FOUND', '__name__을(를) 찾을 수 없습니다');
    return row;
  }
}
