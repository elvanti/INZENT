// 이 feature의 유일한 공개 면(A1). 다른 feature·page는 이 파일로만 import한다.
export { useList__Name__Query, useUpdate__Name__Mutation } from './api';
export type { __Name__Item } from './api';
// components/에 화면이 생기면 여기서 export한다.
