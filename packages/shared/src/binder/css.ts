/**
 * 렌더러가 쓰는 페이지 CSS(원본 HTML 의 페이지 부분만). Tailwind 유틸리티와 함께 쓴다.
 * 화면 UI(헤더·입력칸) 스타일은 들어 있지 않다.
 */
export const BINDER_CSS = `
:root { --theme-outer:#DAE7DE; --theme-primary:#818F7E; --theme-primary-soft:#E7F4EB; --theme-secondary:#F3B15A; --theme-secondary-soft:#FFFDF1; --theme-dark:#464D45; }
.a4-page { width:210mm; height:297mm; background:#fff; margin:0 auto 28px auto; position:relative; overflow:hidden; display:flex; flex-direction:column;
  box-shadow:0 1px 2px rgba(0,0,0,.06),0 12px 32px rgba(15,23,42,.10); border-radius:4px; page-break-after:always; break-after:page;
  font-family:'Noto Sans KR',-apple-system,BlinkMacSystemFont,sans-serif; color:#222; word-break:keep-all; overflow-wrap:break-word; line-break:strict; }
.a4-page div, .a4-page span, .a4-page td, .a4-page h2 { text-wrap:pretty; }
.a4-page.page-excluded { opacity:.38; filter:grayscale(.7); }
.a4-sage-frame { background-color:var(--theme-outer); padding:10mm 11mm 7mm 11mm; width:100%; flex:1; min-height:0; display:flex; flex-direction:column; }
.a4-white-card { background:#fff; border-radius:24px; width:100%; height:100%; position:relative; overflow:hidden; display:flex; flex-direction:column; }
.universal-planner-footer { background-color:var(--theme-outer); border-top:1px solid rgba(0,0,0,.08); padding:3.5mm 13mm; width:100%; flex-shrink:0;
  display:flex; justify-content:space-between; align-items:center; gap:14px; }
.universal-planner-footer > div { flex:0 1 auto; min-width:0; display:flex; align-items:center; gap:6px; white-space:nowrap; }
.universal-planner-footer > div:nth-child(2) { flex:0 1 auto; }
.universal-planner-footer .sync-planner-name, .universal-planner-footer .sync-company-name, .universal-planner-footer .sync-phone-number, .universal-planner-footer .sync-fax-email {
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12.5px; min-width:0; }
.universal-planner-footer svg { width:16px; height:16px; flex:none; }
.binder-table { width:100%; border-collapse:collapse; table-layout:fixed; }
.binder-table th { background-color:var(--theme-dark); color:#fff; font-weight:700; font-size:11.5px; padding:4.5px 4px; text-align:center; border:1px solid #d1d5db; }
.binder-table td { font-size:10.8px; line-height:1.2; padding:2.9px 5px; text-align:center; border:1px solid #e2e8f0; color:#262626; word-break:keep-all; }
.fill-grow { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; }
.fill-col { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; }
.fill-col > * { flex:1 1 auto; }
.fill-col > .items-start { align-items:center; }
.fill-even { flex:1 1 auto; display:flex; flex-direction:column; justify-content:space-evenly; min-height:0; }
.fill-table { flex:1 1 auto; display:flex; flex-direction:column; min-height:0; }
.fill-table > table { height:100%; }
.fill-cards > * { display:flex; flex-direction:column; }
.fill-cards > * > :last-child { flex:1 1 auto; display:flex; flex-direction:column; justify-content:space-evenly; }
.fill-cards-grid > * { display:flex; flex-direction:column; }
.fill-cards-grid > * > :last-child { flex:1 1 auto; align-content:space-evenly; }
.fill-stretch { flex:1 1 auto; align-content:stretch !important; align-items:stretch !important; }
.fill-stretch > div:not(.flex) { display:flex; flex-direction:column; justify-content:center; }
.fill-stretch > .justify-between { justify-content:center; gap:8px; }
.doc-grid { min-height:0; align-items:stretch; }
.doc-col { display:flex; flex-direction:column; min-height:0; }
.doc-table { height:100%; }
.doc-table td { font-size:11.5px; }
.doc-table td:first-child { white-space:nowrap; letter-spacing:-0.03em; }
.doc-table th { font-size:12.5px; padding:6px 4px; }
.pet-edit { outline:none; border-radius:6px; padding:2px 6px; margin:-2px -6px; transition:background .15s; }
.pet-edit:hover { background:rgba(245,158,11,.08); }
.pet-edit:focus { background:rgba(245,158,11,.12); }
.pet-edit:empty::before { content:attr(data-ph); color:#c4b59a; font-weight:500; pointer-events:none; }
.pet-memo { flex:1 1 auto; min-height:60mm; white-space:pre-wrap; font-size:14px; line-height:32px; color:#262626;
  background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 31px,#d4d4d4 31px,#d4d4d4 32px); background-attachment:local; }
.img-replace-wrap[data-img-slot="pet_profile_photo"] { cursor:pointer; }
@media print {
  @page { size:A4 portrait; margin:0; }
  html, body { background:#fff !important; margin:0 !important; padding:0 !important; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  .no-print, .page-floating-bar, .pet-photo-hint, .a4-page.page-excluded { display:none !important; }
  .a4-page { margin:0 !important; box-shadow:none !important; border-radius:0 !important; zoom:1 !important; transform:none !important; }
  .a4-page:last-of-type { page-break-after:auto !important; break-after:auto !important; }
  .pet-edit:empty::before { content:""; }
  .pet-edit { background-color:transparent !important; }
}
`;
