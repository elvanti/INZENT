# modules/sensitive (자리)

bz_crypto 풀은 이 모듈 안에서만 만든다(경계 R9, N38 제안). 암호문·래핑본 응답, `document_ready` 전이(문서 등록) 같은
민감 경로 라우트가 여기 온다(TASK-033·046·072). 이 모듈 밖에서 내부 파일을 import 하면 lint가 막는다.
