# retention PoC

보관·파기(S08) 화면. 판정은 `packages/shared/src/retention` 엔진이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check
npm run build && npm run preview   # 다른 터미널에서 npm run smoke
```

- 청구·파일별 파기 후보 / 보관 / 보류(진행 중·청구 보관 중), 시계 +1일·+30일.
- 조직 해지: 요청 → 유예 30일(반출 가능·취소 가능) → 파기 예정(반출 불가·취소 불가) → 파기 잡 완료 → 해지됨.
