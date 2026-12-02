// pdf-lib에는 자동 줄바꿈이 없다. 한글은 어절(공백) 단위로 나누고, 한 어절이 칸보다 길면 글자 단위로 자른다.
export interface Measurer {
  widthOfTextAtSize(text: string, size: number): number;
}

export function wrapText(font: Measurer, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        cur = next;
        continue;
      }
      if (cur) lines.push(cur);
      cur = '';
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        cur = word;
        continue;
      }
      for (const ch of word) {
        if (cur && font.widthOfTextAtSize(cur + ch, size) > maxWidth) {
          lines.push(cur);
          cur = ch;
        } else cur += ch;
      }
    }
    lines.push(cur);
  }
  return lines;
}

/**
 * 칸(maxWidth × maxLines)에 들어가도록 글자 크기를 size에서 minSize까지 0.5pt씩 줄인다.
 * minSize에서도 넘치면 overflow=true(호출자가 "별지 참조" 등으로 처리 — 조용히 자르지 않는다).
 */
export function fitText(
  font: Measurer,
  text: string,
  opts: { size: number; minSize: number; maxWidth: number; maxLines: number },
) {
  // 줄 수뿐 아니라 줄 너비도 본다(한 글자도 칸보다 넓으면 줄바꿈으로 줄지 않는다). minSize 도 꼭 시도한다(0.5 간격이 건너뛰지 않게)
  const fits = (lines: string[], s: number) =>
    lines.length <= opts.maxLines && lines.every((l) => font.widthOfTextAtSize(l, s) <= opts.maxWidth);
  const sizes: number[] = [];
  for (let s = opts.size; s > opts.minSize; s -= 0.5) sizes.push(s);
  sizes.push(opts.minSize);
  for (const s of sizes) {
    const lines = wrapText(font, text, s, opts.maxWidth);
    if (fits(lines, s)) return { size: s, lines, overflow: false };
  }
  const lines = wrapText(font, text, opts.minSize, opts.maxWidth);
  return { size: opts.minSize, lines, overflow: true };
}

/**
 * 줄마다 기준선 y. 기본은 y 가 첫 줄. middle 이면 설계 칸(maxLines 줄 × designLh 간격, y 가 첫 줄)의
 * 세로 가운데에 실제 줄 묶음(count 줄 × lh 간격)의 가운데를 맞춘다 — 두 줄 칸에 한 줄만 들어가도 칸 가운데에.
 */
export function baselines(
  y: number,
  count: number,
  lh: number,
  opts: { valign?: 'top' | 'middle'; maxLines?: number; designLh?: number } = {},
): number[] {
  const m = opts.maxLines ?? 1;
  const top =
    opts.valign === 'middle' && m > 1 ? y - ((m - 1) * (opts.designLh ?? lh)) / 2 + ((count - 1) * lh) / 2 : y;
  return Array.from({ length: count }, (_, n) => top - n * lh);
}
