// 더미 서명 PNG(투명 배경)와 더미 첨부 JPEG(스트레스용) 생성. 실제 개인정보 없음.
import { PNG } from 'pngjs'; import jpeg from 'jpeg-js'; import fs from 'node:fs';
const W = 400, H = 160, png = new PNG({ width: W, height: H });
const dot = (x, y) => { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
  const px = Math.round(x + dx), py = Math.round(y + dy); if (px < 0 || py < 0 || px >= W || py >= H) continue;
  const i = (py * W + px) * 4; png.data[i] = 10; png.data[i + 1] = 10; png.data[i + 2] = 60; png.data[i + 3] = 255; } };
for (let t = 0; t < 1; t += 0.0005) dot(30 + t * 340, 80 + Math.sin(t * 18) * 40 * (1 - t * 0.5) + Math.cos(t * 5) * 15);
fs.writeFileSync('assets/signature.png', PNG.sync.write(png));
// 첨부 더미: 1240x1754(A4 150dpi) 노이즈 JPEG 1장을 만들어 50번 재사용(바이트는 동일해도 pdf-lib은 매번 별도 객체로 임베드)
const w = 1240, h = 1754, raw = Buffer.alloc(w * h * 4); let seed = 12345;
for (let i = 0; i < w * h; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; const v = 200 + (seed >>> 24) % 55; const g = (i % w) / w * 40;
  raw[i * 4] = v - g; raw[i * 4 + 1] = v; raw[i * 4 + 2] = v - 20; raw[i * 4 + 3] = 255; }
fs.writeFileSync('assets/attachment-dummy.jpg', jpeg.encode({ data: raw, width: w, height: h }, 80).data);
