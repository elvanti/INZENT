// 이 모듈의 유일한 공개 면(ARCHITECTURE.md A1). 다른 모듈·container·app은 이 파일로만 import한다.
export { __camel__Routes } from './routes.js';
// 다른 모듈이 쓰는 tx 인자 함수 타입이 있으면 여기서 export한다(예: SignatureWriter.insertInPerson(tx, …)).
