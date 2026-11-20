import { renderToStaticMarkup } from 'react-dom/server';
import { safeFileName } from '../lib/download';
import { ClaimDocument, PRINT_CSS, type ClaimDocumentProps } from './ClaimDocument';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 문서 제목 겸 저장 파일 이름(확장자 제외). */
export function claimDocumentName(props: Pick<ClaimDocumentProps, 'insurers' | 'dental' | 'claimDate'>): string {
  const kind = props.dental ? '치아보험청구_및_치과치료확인서' : '보험금청구서';
  const [only] = props.insurers;
  const who = props.insurers.length === 1 && only ? only.name : `통합_${props.insurers.length}개사`;
  return safeFileName(`${who}_${kind}_${props.claimDate}`);
}

/** 보험사마다 한 장(치아보험이면 치과치료확인서 서식까지)씩 담은 인쇄용 HTML 문서. */
export function buildClaimHtml(props: ClaimDocumentProps): string {
  const body = renderToStaticMarkup(<ClaimDocument {...props} />);
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(claimDocumentName(props))}</title>
<style>${PRINT_CSS}</style>
</head>
<body>${body}</body>
</html>`;
}

/**
 * 새 창에 문서를 띄우고 인쇄 대화상자를 연다(브라우저에서 "PDF로 저장"을 고르면 PDF 가 된다).
 * 팝업이 막혀 창을 열지 못하면 false.
 */
export function openPrintWindow(html: string): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  // 서명 이미지가 그려진 뒤에 인쇄하도록 한 박자 늦춘다.
  win.setTimeout(() => {
    win.focus();
    win.print();
  }, 150);
  return true;
}
