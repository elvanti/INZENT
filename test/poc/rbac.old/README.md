# rbac PoC

권한 매트릭스(S02) 화면. 판정은 모두 `packages/shared/src/rbac` 엔진이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check        # 타입 검사 + 빌드
npm run build && npm run preview   # 다른 터미널에서 npm run smoke (헤드리스 Chrome 점검, 스크린샷 out/smoke)
```

- **판정해 보기**: 역할·권한·최근 MFA 여부 → 허용 / 거부(권한 없음·MFA 필요).
- **대리 접속**: 지원 직원 승인 기간(09:00~18:00)·철회를 바꿔 유효 여부와 민감 열람 불가 확인.
- **역할 × 권한**: `ref.role_permission` 시드 원본 표. 민감·MFA 표시.
