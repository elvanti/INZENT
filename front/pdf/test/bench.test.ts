// 50장 병합 측정(TASK-078 done_when). 기본 실행에서는 건너뛰고 BENCH=1일 때만: BENCH=1 npx vitest run front/pdf/test/bench.test.ts
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { assembleBundle, blankForm, imagesToPdf, mergePdfs, renderOverlay } from '../src';
import { FONT, sampleFields, sampleForm, signaturePng } from './helpers';

const MB = (n: number) => +(n / 2 ** 20).toFixed(1);

/** 스캔 흉내 JPEG(1240×1754, 잡음 섞인 글줄) */
function scanJpeg(seed: number): Uint8Array {
  const c = createCanvas(1240, 1754);
  const g = c.getContext('2d');
  g.fillStyle = '#f7f6f2';
  g.fillRect(0, 0, 1240, 1754);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let y = 80; y < 1700; y += 28) for (let x = 80; x < 1160; x += 6) if (rnd() > 0.35) {
    g.fillStyle = `rgba(30,30,40,${0.3 + rnd() * 0.6})`;
    g.fillRect(x, y + rnd() * 4, 4, 10 + rnd() * 6);
  }
  return new Uint8Array(c.encodeSync('jpeg', 85));
}

describe.skipIf(!process.env.BENCH)('50장 병합 측정', () => {
  it('청구서 오버레이 + JPEG 50장 → 한 PDF', async () => {
    const jpgs = Array.from({ length: 50 }, (_, i) => scanJpeg(i + 1));
    const inBytes = jpgs.reduce((a, b) => a + b.length, 0);
    const form = await sampleForm();
    globalThis.gc?.();
    const m0 = process.memoryUsage();
    const t0 = performance.now();
    const claim = (await renderOverlay({ template: form, font: FONT, fields: sampleFields(signaturePng()) })).bytes;
    const att = await imagesToPdf(jpgs.map((bytes) => ({ type: 'jpg' as const, bytes })));
    const all = await mergePdfs([claim, att]);
    const ms = performance.now() - t0;
    const m1 = process.memoryUsage();
    expect((await PDFDocument.load(all)).getPageCount()).toBe(51);
    console.log(
      JSON.stringify({
        node: process.version,
        arch: process.arch,
        jpegEach: `${MB(inBytes / 50)} MB`,
        jpegTotal: `${MB(inBytes)} MB`,
        ms: Math.round(ms),
        out: `${MB(all.length)} MB`,
        rss: `${MB(m0.rss)} → ${MB(m1.rss)} MB`,
        arrayBuffers: `${MB(m0.arrayBuffers)} → ${MB(m1.arrayBuffers)} MB`,
      }),
    );
  }, 300_000);

  it('D-053 T2-4 assembleBundle: 자체 서식 + JPEG 50장(보험사 3곳이면 3회)', async () => {
    const jpgs = Array.from({ length: 50 }, (_, i) => scanJpeg(i + 1));
    const form = await blankForm(1, [{ page: 0, x: 40, y: 600, width: 515, height: 200 }]);
    globalThis.gc?.();
    const m0 = process.memoryUsage();
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const r = await assembleBundle({ form: { template: form, font: FONT, fields: sampleFields(signaturePng()) }, attachments: jpgs });
      runs.push(Math.round(performance.now() - t0));
      expect(r.pageCount).toBe(51);
    }
    const m1 = process.memoryUsage();
    console.log(JSON.stringify({ case: 'assembleBundle', node: process.version, arch: process.arch, ms: runs, rss: `${MB(m0.rss)} → ${MB(m1.rss)} MB` }));
  }, 300_000);
});
