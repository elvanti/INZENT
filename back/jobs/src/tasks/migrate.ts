// migrate 명령(D-029): 마이그레이터 LOGIN 역할(bz_owner 구성원, BZ_DB_URL_MIGRATOR)로 미적용 마이그레이션을 적용한다.
// 마이그레이션 위치는 @inzent/db 의 MIGRATIONS_DIR(번들 실행은 BZ_MIGRATIONS_DIR 로 주입, D-046).
// 최초 1회 슈퍼유저 절차(역할·DB 준비)는 back/jobs/README.md. 이 명령은 슈퍼유저 연결을 받지 않는다(cli.ts 역할 검사).
import { loadMigrations, migrate, type SqlClient } from '@inzent/db';

export interface MigrateReport {
  applied: string[];
  total: number;
}

export async function runMigrate(db: SqlClient, dir: string): Promise<MigrateReport> {
  const all = loadMigrations(dir);
  return { applied: await migrate(db, all), total: all.length };
}
