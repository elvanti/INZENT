# 보험사 포털 http:// 링크 확인 요청 (UX-34)

작성: coder. 대상: `packages/shared/src/insurer-portal/data.ts`(협업자). data.ts는 고치지 않았다.

아래 4개 URL이 `http://`다. https를 지원하는지 확인하고, 지원하면 data.ts를 https로 바꾼 뒤 `tooling/csp-check/link-allowlist.snapshot.json`(urls·httpException)도 같이 갱신해 달라. 지금은 csp-check가 경고로만 출력한다.

- http://sales.kbinsure.co.kr/ (KB손해 설계전산)
- http://upride.heungkukfire.co.kr (흥국화재 업라이드)
- http://kss.kdblife.co.kr/ (KDB생명 설계전산)
- http://www.cu.co.kr/product/cm/cntnts/cntntsView.do?mi=100183&cntntsId=1235 (신협 공제 안내, 2곳)

data.ts에 URL을 추가·삭제하면 스냅샷과 어긋나 csp-check가 실패한다(의도한 변경이면 스냅샷도 같이 고친다).
