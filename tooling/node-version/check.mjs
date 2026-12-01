// D5: Node 버전 단일 원천은 .nvmrc(정확한 버전). Dockerfile 의 node 태그, CI setup-node, engines 가 이와 어긋나면 실패한다.
/** @returns {string[]} 불일치 목록 */
export function checkNodeVersions({ nvmrc, engines, dockerfiles, ci }) {
  const issues = [];
  const pin = nvmrc.trim().replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(pin)) issues.push(`.nvmrc 는 정확한 버전(x.y.z)이어야 한다: "${pin}"`);
  // 패치까지 비교한다(>=22.18.1 에 22.18.0 이 통과하지 않게). 패치를 생략하면 0
  const min = /^>=\s*(\d+)\.(\d+)(?:\.(\d+))?\s*$/.exec(engines ?? '');
  if (!min) issues.push(`engines.node 형식(>=x.y 또는 >=x.y.z)이 아니다: "${engines}"`);
  else {
    const want = [+min[1], +min[2], +(min[3] ?? 0)];
    const have = pin.split('.').map(Number);
    const cmp = have[0] - want[0] || have[1] - want[1] || have[2] - want[2];
    if (cmp < 0) issues.push(`.nvmrc ${pin} 가 engines ${engines} 보다 낮다`);
  }
  for (const [path, text] of Object.entries(dockerfiles)) {
    // `FROM node:<태그>` 와 `ARG NODE_IMAGE=node:<태그>@sha256:…`(back/Dockerfile) 둘 다. 태그는 '-' 앞(버전)만 비교한다
    const tags = [...text.matchAll(/^(?:FROM\s+|ARG\s+\w+=)node:([^\s@]+)/gim)].map((m) => m[1].split('-')[0]);
    if (!tags.length) issues.push(`${path}: node 베이스 이미지가 없다`);
    for (const t of tags) if (t !== pin) issues.push(`${path}: node 태그 ${t} 가 .nvmrc ${pin} 와 다르다`);
  }
  if (!/node-version-file:\s*\.nvmrc/.test(ci))
    issues.push('ci.yml: setup-node 가 node-version-file: .nvmrc 를 쓰지 않는다');
  if (/^\s*node-version:/m.test(ci)) issues.push('ci.yml: node-version 을 직접 적었다(.nvmrc 만 쓴다)');
  return issues;
}
