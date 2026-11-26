# FIX-preflight-pwa 검수: 조건부 PASS
실행: build OK, typecheck OK, pwa-update vitest 2/2 통과.
1. dist/sw.js: message 리스너가 SKIP_WAITING 수신 시 self.skipWaiting() 호출, 자동 skipWaiting 없음. OK.
2. PROD 가드, interval clearInterval, controllerchange reloading 플래그로 무한 reload 없음. OK. (Minor) register().catch 없음 -> 실패 시 unhandled rejection. 첫 방문 시 reg.waiting 안내 없음(의도대로).
3. CSP: dist/index.html 인라인 script 없음(module src 1개), registerSW.js 불필요. OK.
4. layer 순서 theme,base,components,utilities. layer 밖은 html/body[data-scroll-locked]뿐이라 utilities 침범 없음. 다크·coarse 유지. (Minor) body/a 규칙이 base라 구 CSS Modules(layer 밖)가 항상 이김: 의도.
5. preflight 위험: ul/ol 사용 13개 파일, list-style:none은 5개 css에만 있음. ClaimDetail/ClaimEdit/SecurityPanel/Devices/KeyLoss/RecordPanels/HomePage 등은 목록 점/들여쓰기가 사라짐(preflight가 list-style none으로 통일하므로 오히려 UA 불일치 해소). 제목 h1~h6 33개 파일은 font-size/weight가 inherit이 되어 제목 크기 구분이 사라질 수 있음(module css font-size 1건뿐): 스테이징 육안 확인 권고. p/button margin 0 영향은 경미 추정.
조건: 제목 크기 육안 확인, register catch 추가 권장.
