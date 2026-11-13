# 알릴의무 판정 프로토타입 (hira-disclosure)

심평원 '내 진료정보 열람' PDF를 넣으면 표준체와 간편체 알릴의무 항목을 판정하는 화면과 CLI다. 엔진은 `packages/shared/src/hira-disclosure`에 있다.

- 출처: Google AI Studio 앱 'HIRA MedParse Pro'를 2026-11-13에 가져와 다시 짰다. 원본은 PDF 표 추출과 심사 소견을 Gemini가 했다. 이 프로토타입은 둘 다 규칙 엔진으로 바꿨고 AI를 쓰지 않는다.
- 루트 pnpm 워크스페이스 밖에 있는 독립 npm 프로젝트다(`coverage-analysis`, `claim-wizard`와 같은 방식).
- 파일은 브라우저 메모리에서만 읽는다. 저장하지 않고 서버로 보내지도 않는다.

## 실행

```bash
cd test/poc/hira-disclosure
npm install
npm run dev                     # 화면
npm test                        # PDF 열기 테스트 4건(합성 PDF로 암호 없음·틀림·맞음 확인)
npm run check                   # typecheck + test + build
npm run analyze -- a.pdf b.pdf c.pdf d.pdf [--password 900101] [--ref 2026-01-16] [--dump]
                                # CLI. 결과는 out/report.txt 와 out/report.json 에 쓴다(git 제외)
HIRA_PDFS="a.pdf;b.pdf" APP_URL=http://localhost:5173/ npm run smoke
                                # 헤드리스 Chrome 으로 화면 확인. HIRA_PDFS 가 없으면 비밀번호 흐름만 확인
```

## 비밀번호

실제 파일은 비밀번호가 걸려 있다. 화면에 비밀번호를 넣고 '잠긴 파일 다시 열기'를 누른다. 암호 해제는 pdf.js 표준 기능(RC4·AES)으로 한다.
- 합성 RC4 파일로는 확인했다.
- 실제 심평원 암호 파일로는 아직 확인하지 못했다(받은 파일은 비밀번호를 푼 상태였다).

## 원본에서 바꾼 것

- Gemini 호출을 뺐다. 추출 프롬프트와 심사 소견 프롬프트, Google 프록시 `backend/`, `.env.local`, `vertex-ai-proxy-interceptor.js`도 뺐다.
- 파일 종류를 이름이 아니라 표 머리글로 가린다.
- 원본의 '주민번호 앞 6자리 = 비밀번호' 가정을 뺐다. 실제로 PDF를 여는지로 확인한다.
- 판정 규칙을 사용자 기준(표준체 4문항, 간편체 3문항)으로 바꿨다. 원본의 '통원 5일 이상' 기준은 쓰지 않는다.
- 수가코드가 없는 출력물에 맞게 수술 판별을 이름 기준으로 바꿨다.

## 주의

- 실제 고객 PDF는 이 폴더에 두더라도 커밋하지 않는다(`.gitignore`의 `*.pdf`).
- 프로토타입이다. 판정은 설계사가 확인하는 보조 자료로만 쓴다.
