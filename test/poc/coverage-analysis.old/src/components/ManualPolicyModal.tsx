import React, { useState, useEffect, useMemo } from 'react';
import { FilePlus2, X, Plus, Trash2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  COVERAGE_GROUPS,
  PolicyStatus,
  RenewalType,
  UNCLASSIFIED_CODE,
  UNCLASSIFIED_GROUP,
  formatExactWon,
  formatKoreanWon,
  toLocalDateString,
} from '@bozone/shared';
import type { CoverageAnalysisRow, CoverageMasterItem, InsurancePolicy, InsuranceRider } from '@bozone/shared';
import { calculatePolicyPayments, generateId, matchRider } from '../lib/engine';
interface ManualPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerId: string;
  masterDB: CoverageMasterItem[];
  analysisRows: CoverageAnalysisRow[];
  defaultStatus?: PolicyStatus;
  onRegisterManualPolicy: (newPolicy: InsurancePolicy) => void;
}

interface DraftRiderItem {
  id: string;
  standardCode: string;
  riderName: string;
  coverageManWon: number;
  renewalType: RenewalType;
}

export const ManualPolicyModal: React.FC<ManualPolicyModalProps> = ({
  isOpen,
  onClose,
  customerId,
  masterDB,
  analysisRows,
  defaultStatus = PolicyStatus.RECOMMENDED,
  onRegisterManualPolicy,
}) => {
  const todayStr = toLocalDateString(new Date());

  const [status, setStatus] = useState<PolicyStatus>(defaultStatus);
  const [renewalType, setRenewalType] = useState<RenewalType>(RenewalType.NON_RENEWAL);
  const [insurerName, setInsurerName] = useState<string>('메리츠화재');
  const [productTitle, setProductTitle] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [paymentYears, setPaymentYears] = useState<number>(20);
  const [endDate, setEndDate] = useState<string>('2065-05-01');
  const [monthlyPremium, setMonthlyPremium] = useState<number>(55000);
  const [draftRiders, setDraftRiders] = useState<DraftRiderItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const groupedMasterOptions = useMemo(() => {
    return COVERAGE_GROUPS.map((groupName) => ({
      groupName,
      items: masterDB.filter((m) => m.categoryGroup === groupName),
    }));
  }, [masterDB]);

  // 주요 부족 항목 칩 표시용 (핵심 항목 또는 부족액 > 0 상위 항목)
  const quickPresetRows = useMemo(() => {
    const keyOrShort = analysisRows.filter((r) => r.isKeyReportItem && r.shortageAmount > 0);
    if (keyOrShort.length >= 6) return keyOrShort.slice(0, 12);
    return analysisRows.filter((r) => r.isKeyReportItem).slice(0, 12);
  }, [analysisRows]);

  useEffect(() => {
    if (isOpen) {
      setStatus(defaultStatus);
      setRenewalType(RenewalType.NON_RENEWAL);
      setInsurerName('메리츠화재');
      setProductTitle('');
      setStartDate(toLocalDateString(new Date()));
      setPaymentYears(20);
      setEndDate('100세 만기');
      setMonthlyPremium(55000);
      setDraftRiders([]);
      setErrorMsg(null);
    }
  }, [isOpen, defaultStatus]);

  if (!isOpen) return null;

  const paymentCalc = calculatePolicyPayments(startDate, paymentYears, monthlyPremium);
  const totalExpectedPremium = Math.max(0, monthlyPremium * paymentYears * 12);

  // 핵심 표준 보장 중 부족한 항목 자동 채우기
  const handleFillShortageRiders = () => {
    const shortageItems = analysisRows.filter((row) => row.isKeyReportItem && row.shortageAmount > 0);
    if (shortageItems.length === 0) {
      handleAddBlankRider();
      return;
    }

    const existingCodes = new Set(draftRiders.map((r) => r.standardCode));
    const toAdd: DraftRiderItem[] = shortageItems
      .filter((item) => !existingCodes.has(item.standardCode))
      .map((item) => ({
        id: generateId('draft_rid'),
        standardCode: item.standardCode,
        riderName: item.standardName,
        coverageManWon: Math.max(5, Number((item.shortageAmount / 10000).toFixed(1))),
        renewalType,
      }));

    setDraftRiders((prev) => [...prev, ...toAdd]);
  };

  const handleQuickAddPreset = (row: CoverageAnalysisRow) => {
    const defaultManWon =
      row.shortageAmount > 0
        ? Number((row.shortageAmount / 10000).toFixed(1))
        : Number((row.recommendedAmount / 10000).toFixed(1));

    setDraftRiders((prev) => [
      ...prev,
      {
        id: generateId('draft_rid'),
        standardCode: row.standardCode,
        riderName: row.standardName,
        coverageManWon: Math.max(5, defaultManWon || 100),
        renewalType,
      },
    ]);
  };

  const handleAddBlankRider = () => {
    const first = masterDB[0];
    setDraftRiders((prev) => [
      ...prev,
      {
        id: generateId('draft_rid'),
        standardCode: first ? first.standardCode : UNCLASSIFIED_CODE,
        riderName: first ? first.standardName : '',
        coverageManWon: first ? Math.round(first.recommendedAmount / 10000) : 1000,
        renewalType,
      },
    ]);
  };

  const handleUpdateDraftRider = (id: string, updates: Partial<DraftRiderItem>) => {
    setDraftRiders((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, ...updates };
        if (updates.standardCode !== undefined) {
          const found = masterDB.find((m) => m.standardCode === updates.standardCode);
          if (found) {
            next.riderName = found.standardName;
          }
        } else if (updates.riderName !== undefined && next.standardCode === UNCLASSIFIED_CODE) {
          const autoMatched = matchRider('', updates.riderName, masterDB);
          if (autoMatched) {
            next.standardCode = autoMatched.standardCode;
          }
        }
        return next;
      }),
    );
  };

  const handleRemoveDraftRider = (id: string) => {
    setDraftRiders((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const combinedName = `${insurerName.trim()} ${productTitle.trim()}`.trim();
    if (!combinedName) {
      setErrorMsg('보험사명 또는 보험 상품명을 입력해 주세요.');
      return;
    }

    const validRiders: InsuranceRider[] = draftRiders
      .filter((r) => r.riderName.trim() !== '')
      .map((r) => {
        const krw = Math.max(0, Math.round(r.coverageManWon * 10000));
        const master = masterDB.find((m) => m.standardCode === r.standardCode);
        const isMatched = Boolean(master) && r.standardCode !== UNCLASSIFIED_CODE;
        return {
          riderId: generateId('rid'),
          isMatched,
          isIncludedInCalc: isMatched,
          standardCode: master ? master.standardCode : UNCLASSIFIED_CODE,
          categoryGroup: master ? master.categoryGroup : UNCLASSIFIED_GROUP,
          riderName: master ? master.standardName : r.riderName.trim(),
          originalRawName: r.riderName.trim(),
          coverageAmount: krw,
          coverageDisplayText: formatKoreanWon(krw),
          renewalType: r.renewalType,
        };
      });

    const newPolicy: InsurancePolicy = {
      policyId: generateId('pol'),
      customerId,
      status,
      renewalType,
      productName: combinedName,
      startDate: startDate || todayStr,
      endDate: endDate.trim() || '100세 만기',
      paymentYears,
      monthlyPremium: Math.max(0, Math.round(monthlyPremium)),
      paidAmount: status === PolicyStatus.RECOMMENDED ? 0 : paymentCalc.paidAmount,
      remainingAmount: status === PolicyStatus.RECOMMENDED ? totalExpectedPremium : paymentCalc.remainingAmount,
      riders: validRiders,
    };

    onRegisterManualPolicy(newPolicy);
    onClose();
  };

  const INSURER_PRESETS = [
    '메리츠화재',
    '현대해상',
    'DB손해보험',
    'KB손해보험',
    '삼성화재',
    '한화손해보험',
    '신한라이프',
    '삼성생명',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* 헤더 */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-indigo-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <FilePlus2 className="w-5 h-5" />
            </div>
            <div>
              <h2 id="manual-modal-title" className="text-base font-bold text-slate-900">
                신규 가입제안(권유) / 보유보험 직접 등록
              </h2>
              <p className="text-xs text-slate-500">
                113개 스태틱 표준 보장에서 부족한 담보를 골라 신규 제안 플랜(`권유`)을 구성합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 폼 본문 */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-6 overflow-y-auto space-y-5 flex-1">
            {/* 1. 상태 및 갱신유형 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">등록 상태 구분</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setStatus(PolicyStatus.RECOMMENDED)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      status === PolicyStatus.RECOMMENDED
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    권유 (신규 가입제안)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatus(PolicyStatus.ACTIVE)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      status === PolicyStatus.ACTIVE
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    유지 (기존 보유보험)
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">주계약 갱신 구분</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRenewalType(RenewalType.NON_RENEWAL)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      renewalType === RenewalType.NON_RENEWAL
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    비갱신형
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenewalType(RenewalType.RENEWAL)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      renewalType === RenewalType.RENEWAL
                        ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    갱신형
                  </button>
                </div>
              </div>
            </div>

            {/* 2. 보험사 및 상품명 */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">보험사 빠른선택:</span>
                {INSURER_PRESETS.map((ins) => (
                  <button
                    key={ins}
                    type="button"
                    onClick={() => setInsurerName(ins)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${
                      insurerName === ins
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {ins}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">보험회사명</label>
                  <input
                    type="text"
                    value={insurerName}
                    onChange={(e) => {
                      setInsurerName(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="예: 메리츠화재"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 outline-none"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">보험 상품명 / 제안 플랜명</label>
                  <input
                    type="text"
                    value={productTitle}
                    onChange={(e) => {
                      setProductTitle(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="예: (무) 알파Plus 부족보장 보완플랜"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 focus:border-indigo-500 outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 3. 가입일 / 납입년수 / 만기 / 월보험료 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">가입(설계)일자</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">납입년수</label>
                <select
                  value={paymentYears}
                  onChange={(e) => setPaymentYears(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  {[5, 10, 15, 20, 25, 30].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}년납
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">만기일자 / 세만기</label>
                <input
                  type="text"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  placeholder="예: 2065-05-01"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">월 납입보험료 (원)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={monthlyPremium}
                  onChange={(e) => setMonthlyPremium(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border border-indigo-300 bg-indigo-50/40 px-3 py-2 text-xs font-extrabold text-indigo-700"
                />
              </div>
            </div>

            {/* 4. 스태틱 마스터 DB 기반 특약 구성 */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900">
                    제안/가입 특약 구성 ({draftRiders.length}건)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    스태틱 마스터 DB 항목을 선택하면 표준 보장코드와 명칭으로 자동 치환됩니다.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleFillShortageRiders}
                    className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    핵심 부족보장 자동 채우기
                  </button>
                  <button
                    type="button"
                    onClick={handleAddBlankRider}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    특약 행 추가
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                {quickPresetRows.map((row) => {
                  const isShort = row.shortageAmount > 0;
                  return (
                    <button
                      key={row.standardCode}
                      type="button"
                      onClick={() => handleQuickAddPreset(row)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all inline-flex items-center gap-1 ${
                        isShort
                          ? 'bg-rose-50/80 border-rose-200 text-rose-700 hover:bg-rose-100'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Plus className="w-3 h-3" />[{row.standardCode}] {row.standardName}
                      {isShort && (
                        <span className="text-[10px] font-extrabold text-rose-600">
                          (-{formatKoreanWon(row.shortageAmount)})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                {draftRiders.length === 0 ? (
                  <div className="py-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    [핵심 부족보장 자동 채우기] 또는 상단 표준 보장 칩을 클릭해 제안 특약을 구성하세요.
                  </div>
                ) : (
                  draftRiders.map((rider) => (
                    <div
                      key={rider.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateDraftRider(rider.id, {
                              renewalType:
                                rider.renewalType === RenewalType.NON_RENEWAL
                                  ? RenewalType.RENEWAL
                                  : RenewalType.NON_RENEWAL,
                            })
                          }
                          className={`w-full py-1.5 px-2 rounded-lg text-[11px] font-bold border ${
                            rider.renewalType === RenewalType.NON_RENEWAL
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-amber-50 border-amber-200 text-amber-700'
                          }`}
                        >
                          {rider.renewalType}
                        </button>
                      </div>

                      <div className="sm:col-span-4">
                        <select
                          value={rider.standardCode}
                          onChange={(e) =>
                            handleUpdateDraftRider(rider.id, {
                              standardCode: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-blue-200 bg-blue-50/60 px-2 py-1.5 text-[11px] font-bold text-blue-900 outline-none"
                        >
                          <option value={UNCLASSIFIED_CODE}>[UNCLASSIFIED] 미분류 직접입력</option>
                          {groupedMasterOptions.map((grp) => (
                            <optgroup key={grp.groupName} label={`■ ${grp.groupName}`}>
                              {grp.items.map((m) => (
                                <option key={m.standardCode} value={m.standardCode}>
                                  [{m.standardCode}] {m.standardName}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={rider.riderName}
                          onChange={(e) =>
                            handleUpdateDraftRider(rider.id, {
                              riderName: e.target.value,
                            })
                          }
                          placeholder="표시 특약명"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-900"
                        />
                      </div>

                      <div className="sm:col-span-3 flex items-center gap-1.5">
                        <div className="relative flex-1 flex items-center">
                          <input
                            type="number"
                            min={0}
                            step={10}
                            value={rider.coverageManWon}
                            onChange={(e) =>
                              handleUpdateDraftRider(rider.id, {
                                coverageManWon: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 pl-2 pr-8 py-1.5 text-right text-xs font-extrabold text-slate-900"
                          />
                          <span className="absolute right-2 text-[10px] text-slate-400">만원</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftRider(rider.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                          title="특약 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
            <div className="text-xs text-slate-500">
              월 보험료: <strong className="text-slate-900">{formatExactWon(monthlyPremium)}</strong> · 총 납입예정:{' '}
              <strong className="text-slate-800">{formatKoreanWon(totalExpectedPremium)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {status === PolicyStatus.RECOMMENDED ? '가입제안(권유) 상품 등록' : '보유보험(유지) 직접 등록'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
