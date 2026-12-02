// 공개 면 규칙(ARCHITECTURE.md §4.2 A1·A2)과 bz_crypto 풀 접근 제한(R9, REFACTOR_PLAN M2).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileOf, onImports, targetOf } from './resolve.mjs';

// 공개 면이 index.ts 하나인 단위: back 모듈, front feature
const UNITS = [/^(back\/api\/src\/modules)\/([^/]+)(?:\/(.+))?$/, /^(front\/web\/src\/features)\/([^/]+)(?:\/(.+))?$/];

/** A1: 모듈·feature 사이는 상대의 index.ts 로만 import 한다. 같은 단위 안의 import 는 자유. */
export const a1PublicFace = {
  meta: {
    type: 'problem',
    docs: { description: 'A1: 모듈·feature 는 서로 index.ts 로만 import 한다' },
    messages: {
      a1: "경계 A1: '{{unit}}' 의 내부 파일({{rest}})을 직접 import 하지 않는다. 그 단위의 index.ts 로 import 한다.",
    },
    schema: [],
  },
  create(context) {
    const file = fileOf(context);
    if (!file) return {};
    return onImports((node, spec) => {
      const target = targetOf(file, spec);
      if (!target) return;
      for (const re of UNITS) {
        const m = re.exec(target);
        if (!m) continue;
        const [, base, name, rest] = m;
        const unit = `${base}/${name}`;
        if (file.startsWith(`${unit}/`)) return; // 같은 단위 안
        if (rest === undefined || rest === 'index') return; // 공개 면
        context.report({ node, messageId: 'a1', data: { unit, rest } });
        return;
      }
    });
  },
};

/** A2: service.ts 가 있는 모듈에서 routes.ts 는 repo.ts 를 import 하지 않는다. */
export const a2RoutesRepo = {
  meta: {
    type: 'problem',
    docs: { description: 'A2: service 가 있는 모듈의 routes 는 repo 를 직접 부르지 않는다' },
    messages: { a2: '경계 A2: service.ts 가 있는 모듈의 routes.ts 는 repo 를 import 하지 않는다. service 를 거친다.' },
    schema: [],
  },
  create(context) {
    const file = fileOf(context);
    const m = file && /^(back\/api\/src\/modules\/[^/]+)\/routes\.ts$/.exec(file);
    if (!m) return {};
    const dir = m[1];
    if (!existsSync(join(context.cwd, dir, 'service.ts'))) return {};
    return onImports((node, spec) => {
      const target = targetOf(file, spec);
      if (target === `${dir}/repo` || target?.startsWith(`${dir}/repo/`)) context.report({ node, messageId: 'a2' });
    });
  },
};

const isCryptoKey = (key, computed) =>
  (!computed && key.type === 'Identifier' && key.name === 'crypto') ||
  (key.type === 'Literal' && key.value === 'crypto') ||
  (key.type === 'TemplateLiteral' && key.expressions.length === 0 && key.quasis[0]?.value.cooked === 'crypto');
const isDbLike = (n) =>
  (n.type === 'Identifier' && n.name === 'db') ||
  (n.type === 'MemberExpression' &&
    ((!n.computed && n.property.type === 'Identifier' && n.property.name === 'db') ||
      (n.computed && n.property.type === 'Literal' && n.property.value === 'db')));

/**
 * R9: bz_crypto 풀(`db.crypto`)은 sensitive 모듈과 조립 루트(server.ts·container.ts)만 쓴다. 허용 위치는 설정의 ignores 로 준다.
 * 별칭·구조 분해 우회(review/R10_review.md A-R1)를 막기 위해 받는 쪽 이름과 무관하게 `crypto` 속성 접근 자체를 금지한다
 * (back 코드에는 db 말고 crypto 속성을 쓰는 곳이 없다). 예외: `globalThis.crypto`(Web Crypto).
 * 한계: 변수에 담은 키(`const k = 'crypto'; db[k]`)는 db 계열 객체에 대한 비리터럴 계산 접근으로만 잡는다.
 */
export const r9DbCrypto = {
  meta: {
    type: 'problem',
    docs: { description: 'R9: db.crypto 는 sensitive 와 조립 루트에서만' },
    messages: {
      r9: '경계 R9: db.crypto(bz_crypto 풀)는 back/api/src/modules/sensitive 와 조립 루트(server.ts·container.ts)에서만 쓴다.',
      r9Computed: '경계 R9: db 객체의 계산 속성 접근은 R9 검사를 우회할 수 있어 금지한다.',
    },
    schema: [],
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (isCryptoKey(node.property, node.computed)) {
          if (node.object.type === 'Identifier' && node.object.name === 'globalThis') return;
          context.report({ node, messageId: 'r9' });
        } else if (node.computed && isDbLike(node.object) && node.property.type !== 'Literal') {
          context.report({ node, messageId: 'r9Computed' });
        }
      },
      Property(node) {
        if (node.parent.type !== 'ObjectPattern') return;
        if (isCryptoKey(node.key, node.computed)) context.report({ node, messageId: 'r9' });
        // const { [k]: pool } = db, ({ [k]: pool } = db) — 계산된 키는 값을 알 수 없으니 db 구조 분해에서는 막는다(멤버 접근 db[k] 와 같은 규칙)
        else if (node.computed && node.key.type !== 'Literal') {
          const gp = node.parent.parent;
          const src =
            gp?.type === 'VariableDeclarator' ? gp.init : gp?.type === 'AssignmentExpression' ? gp.right : null;
          if (src && isDbLike(src)) context.report({ node, messageId: 'r9Computed' });
        }
      },
    };
  },
};
