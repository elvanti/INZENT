// 마지막 단계: PDF 인쇄 또는 팩스 전송. 팩스는 모의 채널이라 실제로는 아무것도 보내지 않는다.
import type { DeliveryPort } from '@bozone/shared';
import { Download, FlaskConical, Printer, Send } from 'lucide-react';
import { useState } from 'react';
import { isFaxNumber, type Insurer } from '../../data/insurers';
import { localTimeString } from '../../lib/date';
import { downloadTextFile, safeFileName } from '../../lib/download';
import { buildClaimHtml, claimDocumentName, openPrintWindow } from '../../print/printClaim';
import type { ClaimDraft } from './useClaimDraft';

export type FaxPort = DeliveryPort & { readonly simulated: boolean };

interface FaxReceipt {
  ref: string;
  faxNumber: string;
  sentAt: string;
}

interface SubmitPanelProps {
  draft: ClaimDraft;
  port: FaxPort;
}

const hasDirectFax = (insurer: Insurer) => insurer.dispatchMode === 'direct_fax' && isFaxNumber(insurer.faxNumber);

export function SubmitPanel({ draft, port }: SubmitPanelProps) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [receipts, setReceipts] = useState<Record<string, FaxReceipt>>({});
  const [manualNumbers, setManualNumbers] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const direct = draft.selectedInsurers.filter(hasDirectFax);
  const manual = draft.selectedInsurers.filter((i) => !hasDirectFax(i));
  const sentLabel = port.simulated ? '모의 발송 완료' : '발송 접수';

  const sendTo = async (insurer: Insurer, faxNumber: string) => {
    const { ref } = await port.handOff({
      transmissionId: crypto.randomUUID(),
      target: { address: faxNumber },
      document: { claimDocumentId: `draft:${insurer.id}` },
    });
    const sentAt = `${draft.today} ${localTimeString(new Date())}`;
    setReceipts((prev) => ({ ...prev, [insurer.id]: { ref, faxNumber, sentAt } }));
  };

  const sendAll = async () => {
    if (!draft.ready || sending) return;
    setPanelOpen(true);
    setNotice(null);
    setSending(true);
    try {
      await Promise.all(direct.map((insurer) => sendTo(insurer, insurer.faxNumber ?? '')));
    } catch (e) {
      setNotice(`팩스 전송 중 오류가 났습니다: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSending(false);
    }
  };

  const print = () => {
    if (!draft.ready) return;
    const opened = openPrintWindow(buildClaimHtml(draft.documentProps(draft.selectedInsurers)));
    setNotice(opened ? null : '인쇄 창을 열지 못했습니다. 브라우저의 팝업 차단을 해제한 뒤 다시 눌러 주세요.');
  };

  const download = (insurer: Insurer) => {
    const props = draft.documentProps([insurer]);
    const fileName = `${claimDocumentName(props)}_${safeFileName(draft.customer.name)}.html`;
    downloadTextFile(fileName, buildClaimHtml(props), 'text/html;charset=utf-8');
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {!draft.ready && (
        <ul className="mb-3 space-y-0.5 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
          {draft.missing.map((message) => (
            <li key={message}>• {message}</li>
          ))}
        </ul>
      )}
      {notice && (
        <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
          {notice}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={!draft.ready}
          onClick={print}
          className="flex items-center justify-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-5 py-3.5 text-sm font-extrabold text-slate-900 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Printer className="h-4 w-4" />
          PDF로 인쇄하기
        </button>

        <button
          type="button"
          disabled={!draft.ready || sending}
          onClick={() => void sendAll()}
          className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          {sending ? '팩스 전송 중...' : port.simulated ? '팩스 전송 (모의)' : '팩스 전송'}
        </button>
      </div>

      {panelOpen && (
        <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
          {port.simulated && (
            <p className="flex items-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                <strong>데모 화면입니다. 실제 팩스는 발송되지 않습니다.</strong> 아래 접수번호(SIM-…)는 모의 값이며,
                실제 발송은 팩스 서비스가 연결된 뒤에 됩니다.
              </span>
            </p>
          )}

          {direct.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
              <div className="font-extrabold text-emerald-900">
                팩스번호가 등록된 보험사 {draft.dental && '(청구서 + 치과치료확인서 서식)'}
              </div>
              <ul className="mt-2 space-y-1.5">
                {direct.map((insurer) => {
                  const receipt = receipts[insurer.id];
                  return (
                    <li key={insurer.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        {insurer.name} ({insurer.faxNumber})
                      </span>
                      {receipt ? (
                        <span className="font-bold text-emerald-700">
                          ✓ {sentLabel} ({receipt.ref} · {receipt.sentAt})
                        </span>
                      ) : (
                        <span className="text-slate-500">{sending ? '처리 중...' : '대기'}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {manual.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs">
              <div className="font-extrabold text-amber-950">
                팩스번호를 따로 받아야 하는 보험사 (작성 완료 파일 제공 / 번호 입력 전송)
              </div>
              <ul className="mt-2 space-y-2">
                {manual.map((insurer) => {
                  const receipt = receipts[insurer.id];
                  const number = manualNumbers[insurer.id] ?? '';
                  const typed = number.trim() !== '';
                  return (
                    <li key={insurer.id} className="rounded-lg border border-amber-200 bg-white p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {insurer.name}{' '}
                          {insurer.callCenterPhone && (
                            <span className="font-normal text-slate-500">(콜센터 {insurer.callCenterPhone})</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => download(insurer)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                        >
                          <Download className="h-3 w-3" />
                          작성완료 파일 다운로드
                        </button>
                      </div>
                      {insurer.manualFaxInstruction && (
                        <p className="mt-1.5 text-[11px] text-slate-600">{insurer.manualFaxInstruction}</p>
                      )}
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="tel"
                          value={number}
                          onChange={(e) => setManualNumbers((prev) => ({ ...prev, [insurer.id]: e.target.value }))}
                          placeholder="안내받은 팩스번호 입력 (예: 0505-000-0000)"
                          aria-label={`${insurer.name} 팩스번호`}
                          className="flex-1 rounded border border-slate-300 px-2.5 py-1 font-mono text-xs"
                        />
                        <button
                          type="button"
                          disabled={!isFaxNumber(number) || !draft.ready}
                          onClick={() => void sendTo(insurer, number.trim())}
                          className="rounded bg-slate-900 px-3 py-1 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                        >
                          전송{port.simulated && ' (모의)'}
                        </button>
                      </div>
                      {typed && !isFaxNumber(number) && (
                        <p className="mt-1 text-[11px] font-medium text-rose-600">팩스번호 형식을 확인해 주세요.</p>
                      )}
                      {receipt && (
                        <div className="mt-1.5 font-semibold text-emerald-700">
                          ✓ {receipt.faxNumber} {sentLabel} ({receipt.ref})
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
