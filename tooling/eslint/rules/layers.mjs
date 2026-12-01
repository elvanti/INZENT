// 앱 내부 계층 규칙(ARCHITECTURE.md §4.2 A3·A4). 적용 파일은 eslint 설정의 files 가 정한다.
import { fileOf, onImports, targetOf } from './resolve.mjs';

/** A3: back/api 의 core·http·adapters(와 R30 전 현재 위치)는 modules/ 를 import 하지 않는다. container.ts·app.ts 만 modules 를 안다. */
export const a3BackLayers = {
  meta: {
    type: 'problem',
    docs: { description: 'A3: back/api 기반 계층은 modules 를 import 하지 않는다' },
    messages: {
      a3: '경계 A3: back/api 의 기반 계층(core·http·adapters 등)은 modules/ 를 import 하지 않는다({{target}}).',
    },
    schema: [],
  },
  create(context) {
    const file = fileOf(context);
    if (!file) return {};
    return onImports((node, spec) => {
      const target = targetOf(file, spec);
      if (target?.startsWith('back/api/src/modules/') || target === 'back/api/src/modules')
        context.report({ node, messageId: 'a3', data: { target } });
    });
  },
};

// A4: 방향은 app → pages → features → platform·state. 숫자가 작을수록 위 계층이다. 같은 계층끼리는 허용(feature 사이는 A1 이 따로 본다).
const FRONT = 'front/web/src/';
const RANK = { app: 0, pages: 1, features: 2, platform: 3, state: 3 };
const layerOf = (p) => (p.startsWith(FRONT) ? p.slice(FRONT.length).split('/')[0] : null);

/** A4: front/web 의 계층 방향 역행 금지. 계층 밖 루트 파일(main.tsx 등)은 가장 위로 본다(계층에서 import 하면 역행). */
export const a4FrontLayers = {
  meta: {
    type: 'problem',
    docs: { description: 'A4: front/web 계층은 app → pages → features → platform·state 방향으로만 import 한다' },
    messages: {
      a4: "경계 A4: front/web 의 '{{from}}' 계층은 위 계층 '{{to}}' 를 import 하지 않는다(방향: app → pages → features → platform·state).",
    },
    schema: [],
  },
  create(context) {
    const file = fileOf(context);
    const from = file && layerOf(file);
    if (!(from in RANK)) return {};
    return onImports((node, spec) => {
      const target = targetOf(file, spec);
      if (!target?.startsWith(FRONT)) return;
      const to = layerOf(target);
      const toRank = to in RANK ? RANK[to] : -1; // 계층 밖(main.tsx, csp-init.ts 등) = 맨 위
      if (toRank < RANK[from]) context.report({ node, messageId: 'a4', data: { from, to } });
    });
  },
};
