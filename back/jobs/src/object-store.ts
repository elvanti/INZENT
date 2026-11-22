// ObjectStore(shared 포트)의 파일 시스템 구현 — 단일 서버(api FsObjectStore와 같은 디렉터리·키 규칙)에서 key:shred가 객체를 지울 때만 쓴다.
// S3 어댑터는 jobs에 SDK 의존성이 없어 아직 없다(의존성 추가 승인 대기). 키는 서버가 만든 무작위 경로라 '..'·절대 경로를 거부한다.
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { ObjectStore } from '@bozone/shared';

export class FsObjectStore implements ObjectStore {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string): string {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9/_-]*$/.test(key) || key.split('/').includes('..')) throw new Error('bad object key');
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error('bad object key');
    return p;
  }
  async put(key: string, body: Uint8Array): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(key)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  /** 없는 키도 성공(재실행 멱등) */
  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.path(key));
      return true;
    } catch {
      return false;
    }
  }
}
