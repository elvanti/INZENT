// 비밀 값을 파일로 받기(R43): `<이름>_FILE` 에 파일 경로를 준다(컨테이너 비밀 마운트). api·jobs·admin-api 가 같이 쓴다.
import { readFileSync, statSync } from 'node:fs';

/**
 * `<이름>_FILE` 을 읽어 `<이름>` 으로 채운 env 사본을 만든다. 오류·경고에는 변수 이름·파일 경로·권한만 쓰고 내용은 쓰지 않는다.
 * - env 와 파일을 동시에 주면 거부한다(어느 값이 쓰였는지 모호해지므로).
 * - 끝의 줄바꿈(\n·\r\n, 여러 개)만 뗀다. 그 밖의 공백은 값의 일부로 둔다.
 * - group·other 가 접근할 수 있는 권한이면 경고만 한다. 컨테이너 비밀 마운트(compose secrets 등)는 0444 로 보이는 경우가 있고
 *   컨테이너 안은 단일 사용자라, 거부하면 정상 배포가 막힌다. 호스트 쪽 원본 파일 0400 은 runbook(R55·R60)에서 지킨다.
 */
export function readSecretFiles(
  env: NodeJS.ProcessEnv,
  keys: readonly string[],
): { env: NodeJS.ProcessEnv; issues: string[]; warnings: string[] } {
  const out: NodeJS.ProcessEnv = { ...env };
  const issues: string[] = [];
  const warnings: string[] = [];
  for (const k of keys) {
    const path = env[`${k}_FILE`];
    if (!path) continue;
    if (env[k]) {
      issues.push(`${k}: env 와 ${k}_FILE 을 동시에 지정할 수 없다`);
      continue;
    }
    let content: string;
    try {
      content = readFileSync(path, 'utf8');
      const mode = statSync(path).mode & 0o777;
      if (process.platform !== 'win32' && mode & 0o077)
        warnings.push(`${k}_FILE: 권한 0${mode.toString(8)} — group·other 가 접근할 수 있다(${path}). 0400 을 권한다`);
    } catch (e) {
      issues.push(`${k}_FILE: 읽을 수 없음(${(e as NodeJS.ErrnoException).code ?? 'error'}) ${path}`);
      continue;
    }
    const value = content.replace(/(\r?\n)+$/, '');
    if (!value) {
      issues.push(`${k}_FILE: 빈 파일 ${path}`);
      continue;
    }
    out[k] = value;
    delete out[`${k}_FILE`];
  }
  return { env: out, issues, warnings };
}
