// 근거: plan/extensibility.md §5 "같은 패턴 적용 대상: ObjectStore(S3/MinIO)", stack-proposal §7-2.
// 메서드 집합은 문서에 없어 put/get/delete/exists 최소형이다. 스트리밍 업로드(stack-proposal §4-2)는 미정으로 남긴다.
export interface ObjectStore {
  put(key: string, body: Uint8Array): Promise<void>;
  /** 없으면 null. */
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
