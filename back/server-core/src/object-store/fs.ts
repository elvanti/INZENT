// ObjectStore(shared 포트) 파일 시스템 구현 — 개발·단일 서버용. 키는 서버가 만든 무작위 경로(t/<tenant>/<uuid>)라 경로 탈출 문자가 없지만
// 그래도 '..'·절대 경로를 거부한다. 저장되는 것은 브라우저가 암호화한 봉투뿐이다.
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { ObjectStore } from '@inzent/shared';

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
