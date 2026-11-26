# UX-13·14 검수 (FileDropzone, CustomerCombobox)

판정: 조건부 PASS (필수 수정 2건)

실행: ui 대상 테스트 4건 통과, pnpm typecheck 통과. 경계(router·shared·상태 import 없음), style 주입 없음, objectURL revoke 구현 확인.

## 필수 수정
1. 경쟁 조건 테스트 부재: CustomerCombobox의 stale 가드(늦게 온 이전 응답 무시)는 구현돼 있으나 테스트가 없다(디바운스 1건만). 느린 이전 응답이 최신 결과를 덮지 않는 테스트 추가.
2. FileDropzone 한도 거부: `onPaste`는 div 포커스일 때만 동작하고 테스트도 없다. 붙여넣기 테스트 추가(또는 한계를 보고서에 명시). 또 거부 목록 key가 파일명이라 동명 파일 중복 시 key 충돌(FileDropzone.tsx rejects map) → index 포함.

## 권고
- FileDropzone.tsx: 내부 input 클릭이 div onClick으로 버블링. input에 onClick stopPropagation 권장.
- CustomerCombobox: search 실패를 "결과 없음"으로 표시(오류 구분 없음). search prop 불안정 참조 시 재조회 → 부모에 useCallback 안내 주석.
- 거부 메시지가 role=alert 목록으로 즉시 표시되어 한도 초과 즉시 거부 충족. 드롭존 role=button 내부에 input(hidden)이 있어 구조상 허용.
