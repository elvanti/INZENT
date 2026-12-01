// 테스트용 최소 PDF(한 쪽, 영문 한 줄). password 를 주면 표준 보안 처리기(RC4 40비트, V1 R2)로 잠근다. test/poc/hira-disclosure/test/make-pdf.ts 에서 옮김.
// 심평원 PDF 를 저장소에 넣을 수 없어서(실제 의료 기록) 암호 해제 경로는 이 파일로 확인한다.
import { createHash } from 'node:crypto';

const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
  }
  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
    out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!;
  }
  return out;
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest();
const padPassword = (p: string) => Buffer.concat([Buffer.from(p, 'latin1'), PAD]).subarray(0, 32);

export function makePdf(text: string, password?: string): Uint8Array {
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  let content: Buffer = Buffer.from(`BT /F1 12 Tf 72 700 Td (${text}) Tj ET`, 'latin1');
  let encryptObj = '';
  if (password !== undefined) {
    const P = -4;
    const O = rc4(md5(padPassword(password)).subarray(0, 5), padPassword(password));
    const pBytes = Buffer.alloc(4);
    pBytes.writeInt32LE(P);
    const key = md5(padPassword(password), O, pBytes, id).subarray(0, 5);
    const U = rc4(key, PAD);
    // 4번 객체(내용 스트림)를 그 객체 전용 키로 잠근다.
    const objKey = md5(key, Buffer.from([4, 0, 0, 0, 0])).subarray(0, 10);
    content = rc4(objKey, content);
    encryptObj = `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`;
  }
  const objects: (string | Buffer)[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  if (encryptObj) objects.push(encryptObj);
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [];
  let pos = chunks[0]!.length;
  objects.forEach((body, i) => {
    const buf = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`, 'latin1'),
      typeof body === 'string' ? Buffer.from(body, 'latin1') : body,
      Buffer.from('\nendobj\n', 'latin1'),
    ]);
    offsets.push(pos);
    chunks.push(buf);
    pos += buf.length;
  });
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R${encryptObj ? ` /Encrypt ${objects.length} 0 R` : ''} /ID [<${id.toString('hex')}> <${id.toString('hex')}>] >>`,
    'startxref',
    String(pos),
    '%%EOF',
  ].join('\n');
  chunks.push(Buffer.from(xref, 'latin1'));
  return new Uint8Array(Buffer.concat(chunks));
}
