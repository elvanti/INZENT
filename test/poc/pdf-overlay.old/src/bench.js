// Node/브라우저 공용 실행기. 결과 PDF 바이트와 측정값을 반환한다.
import { buildSampleForm, overlay, attachmentsStress, patchFontkit } from './core.js';

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function sha256(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function runAll(libs, { fontBytes, signaturePng, attachmentJpg, runs = 5, memProbe = () => null }) {
  const out = { pdfs: {}, metrics: {} };
  const fixed = { ...libs, fontkit: patchFontkit(libs.fontkit) };
  const formBytes = await buildSampleForm(fixed, fontBytes, true); // 샘플 양식(외부 PDF 대역)은 패치본으로 생성
  out.pdfs['form'] = formBytes;
  out.metrics.fontBytes = fontBytes.length; out.metrics.formBytes = formBytes.length;
  for (const [name, subset, l] of [['subset-plain', true, libs], ['subset-padfix', true, fixed], ['full', false, libs]]) { const ts = []; let last;
    for (let i = 0; i < runs; i++) { last = await overlay(l, formBytes, fontBytes, signaturePng, { subset }); ts.push(last.timings); }
    out.pdfs[name] = last.bytes;
    out.metrics[name] = {
      pdfBytes: last.bytes.length, sha256: await sha256(last.bytes),
      firstRunMs: Math.round(ts[0].total), medianMs: Math.round(median(ts.map((t) => t.total))),
      medianEmbedFontMs: Math.round(median(ts.map((t) => t.embedFont))),
      medianSaveMs: Math.round(median(ts.map((t) => t.save))), runs,
    };
  }
  // 첨부 50장 스트레스(메모리: 전후 스냅샷)
  const images = Array.from({ length: 50 }, () => attachmentJpg);
  const before = memProbe();
  const r = await attachmentsStress(libs, images, { w: 1240, h: 1754 });
  const after = memProbe();
  out.pdfs['attach50'] = r.bytes;
  out.metrics.attach50 = { pages: 50, inputJpgBytesEach: attachmentJpg.length, pdfBytes: r.bytes.length, ms: Math.round(r.ms), memBefore: before, memAfter: after };
  return out;
}
