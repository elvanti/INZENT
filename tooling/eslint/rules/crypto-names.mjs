// crypto-core 이름 단위 import 제한(D-060 ③·⑤, SE-06).
// - r9-decrypt-field: 평문을 만드는 decryptField 는 back/api modules/sensitive(와 옛 브라우저 경로 허용 목록)만 import 한다.
// - dek-wrap-frozen: 기기 래핑 함수 wrapDek·unwrapDek·rewrapDek 는 새로 import 하지 않는다(지금 쓰는 파일만 허용, SE-20 에서 함수째 제거).
// 이름 import·re-export 를 잡고, 이름을 숨기는 namespace import(`import * as`)·`export *`·동적 import() 도 막는다.
// 한계: 이름 import 한정이다. createFieldCrypto(...).decryptField 같은 메서드 호출은 보지 않는다(front 옛 경로, SE-17 에서 제거).
import { staticSource } from './resolve.mjs';

const SOURCE = '@inzent/crypto-core';

function namesRule(names, description, message) {
  return {
    meta: {
      type: 'problem',
      docs: { description },
      messages: {
        name: `${message} ('{{name}}')`,
        namespace: `${message} (namespace import 금지)`,
        dynamic: `${message} (동적 import 금지)`,
      },
      schema: [],
    },
    create(context) {
      // 따옴표 이름(import { "decryptField" as d })은 Literal 이라 이름이 .value 에 있다
      const nameOf = (n) => (n ? (n.type === 'Literal' ? String(n.value) : n.name) : null);
      const check = (node) => {
        if (node.source?.value !== SOURCE) return;
        for (const s of node.specifiers ?? []) {
          if (s.type === 'ImportNamespaceSpecifier' || s.type === 'ExportNamespaceSpecifier')
            context.report({ node: s, messageId: 'namespace' });
          const name =
            s.type === 'ImportSpecifier' ? nameOf(s.imported) : s.type === 'ExportSpecifier' ? nameOf(s.local) : null;
          if (name && names.includes(name)) context.report({ node: s, messageId: 'name', data: { name } });
        }
        if (node.type === 'ExportAllDeclaration') context.report({ node, messageId: 'namespace' });
      };
      // 식 없는 템플릿(import(`@inzent/crypto-core`))도 같은 지정자다
      const dynamic = (node) => {
        if (staticSource(node.source) === SOURCE) context.report({ node, messageId: 'dynamic' });
      };
      return {
        ImportDeclaration: check,
        ExportNamedDeclaration: check,
        ExportAllDeclaration: check,
        ImportExpression: dynamic,
      };
    },
  };
}

export const r9DecryptField = namesRule(
  ['decryptField'],
  'D-060 ③: decryptField 는 modules/sensitive 에서만 import 한다',
  '경계 R9(D-060): 평문을 만드는 decryptField 는 back/api/src/modules/sensitive 에서만 쓴다',
);

export const dekWrapFrozen = namesRule(
  ['wrapDek', 'unwrapDek', 'rewrapDek'],
  'D-060 ⑤: 기기 래핑 DEK 함수는 새로 import 하지 않는다',
  'D-060: 기기 래핑 DEK 함수(wrapDek·unwrapDek·rewrapDek)는 폐지 예정이라 새로 쓰지 않는다',
);
