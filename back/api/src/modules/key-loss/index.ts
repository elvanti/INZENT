// 키 분실 선언·취소·상태(D-053 T1-2, FN-057, N31 (a)). 이 모듈의 유일한 공개 면(ARCHITECTURE.md A1).
// 파기(shred) 실행은 jobs(back/jobs/src/tasks/key-shred.ts)가 한다 — 여기는 선언·유예·취소까지만.
export { keyLossRoutes } from './routes.js';
