// 저장소 로컬 ESLint 플러그인(이름 'bozone'). 규칙 설명은 각 파일과 ARCHITECTURE.md §4.2.
import { dekWrapFrozen, r9DecryptField } from './crypto-names.mjs';
import { a6EngineClock, a6EngineImports } from './engine.mjs';
import { a3BackLayers, a4FrontLayers } from './layers.mjs';
import { a1PublicFace, a2RoutesRepo, r9DbCrypto } from './public-face.mjs';

export const plugin = {
  meta: { name: 'bozone' },
  rules: {
    'a1-public-face': a1PublicFace,
    'a2-routes-repo': a2RoutesRepo,
    'r9-db-crypto': r9DbCrypto,
    'a3-back-layers': a3BackLayers,
    'a4-front-layers': a4FrontLayers,
    'a6-engine-imports': a6EngineImports,
    'a6-engine-clock': a6EngineClock,
    'r9-decrypt-field': r9DecryptField,
    'dek-wrap-frozen': dekWrapFrozen,
  },
};
