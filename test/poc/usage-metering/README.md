# usage-metering PoC

사용량 계량(S04) 화면. 계량·집계·한도·청구서 판단은 `packages/shared/src/usage` 엔진이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check
npm run build && npm run preview   # 다른 터미널에서 npm run smoke
```

- 팩스 전달 10장 → 같은 알림 재수신은 건너뜀 → 실패 환불 4장(음수) → 같은 접수번호인데 12장이면 충돌.
- 문자 한도(계약 덮어쓰기 10건) 80% 경고·초과, 저장 0.1+0.2 = 0.3(정수 연산).
- 청구서 초안: 초과 단가가 정해지기 전(N6)이라 월 요금 + 부가세만.
