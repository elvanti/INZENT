# audit-chain PoC

감사 로그 해시 체인(S03) 화면. 정규화·해시·검증은 `packages/shared/src/audit-chain` 엔진이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check
npm run build && npm run preview   # 다른 터미널에서 npm run smoke
```

- 가상 기록 6건의 앞 해시·이 행 해시, 1번 행의 정규화 문자열(DB `audit.append` v2 `jsonb_build_array`와 같은 바이트, D-032).
- 변조해 보기: 3번 행 내용 고치기(그 행 해시 불일치), 지우기(순번 빈틈), 해시까지 고치기(다음 행 연결 끊김), 체인 전체 다시 쓰기(체인 안에서는 통과하지만 외부 앵커가 잡음).
