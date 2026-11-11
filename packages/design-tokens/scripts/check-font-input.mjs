// font.input 은 입력 전용 글꼴이며 16px 미만이면 iOS 가 입력 시 화면을 확대한다(DESIGN_SPEC §3).
import { source } from './tokens.mjs';

const MIN_PX = 16;
const fontSize = source.font?.input?.$value?.fontSize;
const px = /^\d+(\.\d+)?px$/.test(fontSize ?? '') ? Number.parseFloat(fontSize) : Number.NaN;

if (!(px >= MIN_PX)) {
  console.error(`font.input.fontSize 는 ${MIN_PX}px 이상이어야 함: ${JSON.stringify(fontSize)}`);
  process.exit(1);
}
console.log(`font.input.fontSize ${fontSize} >= ${MIN_PX}px  OK`);
