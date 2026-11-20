# claim-files PoC

청구 첨부(F11)와 서명(F10) 점검 화면. 판정은 `packages/shared/src/claim-files` 엔진과 템플릿 엔진(`data/claim-templates/non_life/v1.json`, `resolveParties`)이 한다. 루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run check        # 타입 검사 + 빌드
npm run build && npm run preview   # 다른 터미널에서 npm run smoke (스크린샷 out/smoke)
```

- **첨부**: 2·10·30장 묶음 추가(한도를 넘으면 묶음 전체 거부 + 더 붙일 수 있는 장수), 삭제 후 1..n 재번호, 맨 앞으로, 원본/스캔.
- **서명**: 미성년·친권(공동/단독)에 따라 필요한 서명자가 바뀜(템플릿 `required_when`), 계약자·수익자 "피보험자와 동일" 토글, 서명 뒤 청구 내용을 고치면 다시 서명.
