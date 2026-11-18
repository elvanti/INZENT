# claim-prefill PoC

고객 자동 채움(F09) 화면. 판정은 `packages/shared/src/claim-prefill`과 템플릿 엔진(손해보험 v1, `resolveParties`)이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check
npm run build && npm run preview   # 다른 터미널에서 npm run smoke
```

- 피보험자·사고일을 고르고 "고객 정보로 채우기": 미성년이면 친권자(부·모)를 관계에서 찾아 채움, 계약자·수익자는 "피보험자와 동일".
- 피보험자 전화를 직접 고친 뒤 다시 채우면 덮어쓰지 않고 "고객 정보와 다름"으로 알림.
- 최하은(관계 "부모"뿐) → 친권자를 정할 수 없다는 안내.
