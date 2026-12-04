// engine 규약(ARCHITECTURE.md §6, §4.2 A6). 적용 파일은 eslint 설정의 files 가 정한다(P2 전까지 현재 shared 경로 목록).
// 전역 I/O 금지는 코어 규칙 no-restricted-globals 로 건다(eslint.config.mjs).
import { builtinModules } from 'node:module';
import { fileOf, onImports, targetOf } from './resolve.mjs';

const NODE_BUILTINS = new Set(builtinModules);
const SHARED = 'packages/shared/src/';

/** A6 의존: @inzent/* 금지, Node 내장 모듈(I/O) 금지, 다른 engine 은 그 index 로만. options: [{ engines: string[] }] */
export const a6EngineImports = {
  meta: {
    type: 'problem',
    docs: { description: 'A6: engine 의존 규약' },
    messages: {
      bozone: '경계 A6: engine 은 다른 @inzent/* 패키지를 import 하지 않는다(zod·contracts·lib·다른 engine 공개 면만).',
      node: "경계 A6: engine 은 Node 내장 모듈('{{name}}')을 import 하지 않는다(I/O 는 호출자가 주입).",
      internal:
        "경계 A6: 다른 engine '{{engine}}' 의 내부 파일({{rest}})을 import 하지 않는다. 그 engine 의 index 로 import 한다.",
    },
    schema: [{ type: 'object', properties: { engines: { type: 'array', items: { type: 'string' } } } }],
  },
  create(context) {
    const file = fileOf(context);
    if (!file?.startsWith(SHARED)) return {};
    const engines = new Set(context.options[0]?.engines ?? []);
    const self = file.slice(SHARED.length).split('/')[0];
    return onImports((node, spec) => {
      if (/^@inzent\//.test(spec)) return context.report({ node, messageId: 'bozone' });
      const bare = spec.replace(/^node:/, '').split('/')[0];
      if (spec.startsWith('node:') || NODE_BUILTINS.has(bare))
        return context.report({ node, messageId: 'node', data: { name: spec } });
      const target = targetOf(file, spec);
      if (!target?.startsWith(SHARED)) return;
      const [engine, ...restParts] = target.slice(SHARED.length).split('/');
      const rest = restParts.join('/');
      if (engine !== self && engines.has(engine) && rest !== '' && rest !== 'index')
        context.report({ node, messageId: 'internal', data: { engine, rest } });
    });
  },
};

/** A6 순수성(시각): Date.now()·인자 없는 new Date()·Date() 금지. 현재 시각은 인자 now 로 받는다. R11b 에서 warn, P2 에서 error. */
export const a6EngineClock = {
  meta: {
    type: 'suggestion',
    docs: { description: 'A6: engine 은 현재 시각을 직접 읽지 않는다' },
    messages: { clock: '경계 A6: engine 은 현재 시각을 직접 읽지 않는다({{what}}). 인자 now 로 받는다.' },
    schema: [],
  },
  create(context) {
    const isDate = (n) => n.type === 'Identifier' && n.name === 'Date';
    return {
      CallExpression(node) {
        const c = node.callee;
        if (c.type === 'MemberExpression' && isDate(c.object) && !c.computed && c.property.name === 'now')
          context.report({ node, messageId: 'clock', data: { what: 'Date.now()' } });
        else if (isDate(c)) context.report({ node, messageId: 'clock', data: { what: 'Date()' } });
      },
      NewExpression(node) {
        if (isDate(node.callee) && node.arguments.length === 0)
          context.report({ node, messageId: 'clock', data: { what: 'new Date()' } });
      },
    };
  },
};
