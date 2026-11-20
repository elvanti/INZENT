// SQL만 둔다. tx를 첫 인자로 받고, PG 오류는 매핑하지 않는다(매핑은 service의 트랜잭션 경계).
import { sql } from 'drizzle-orm';
// TODO(R30 이전 경로): import { rowsOf, type Tx } from '../../db.js';  /  R30 이후: '../../core/db.js'
import { rowsOf, type Tx } from '../../core/db.js';

/** 비민감 열만. 암호문 열은 sensitive 모듈 경로에서만 다룬다. */
export interface __Name__Row {
  id: string;
  updatedAt: string;
}

export async function findById(tx: Tx, id: string): Promise<__Name__Row | undefined> {
  const res = await tx.execute(sql`select id, updated_at::text as "updatedAt" from __name___table where id = ${id}`);
  return rowsOf<__Name__Row>(res)[0];
}
