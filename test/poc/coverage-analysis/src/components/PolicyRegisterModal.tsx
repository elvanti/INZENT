import React, { useState, useMemo } from 'react';
import {
  X,
  CheckCircle2,
  Loader2,
  AlertCircle,
  ClipboardPaste,
  ArrowRightLeft,
  Cpu,
  Plus,
  Trash2,
  Code2,
  Database,
} from 'lucide-react';
import { SAMPLE_POLICY_TEXTS } from '../data/samples';
import {
  COVERAGE_GROUPS,
  RenewalType,
  UNCLASSIFIED_CODE,
  formatExactWon,
  formatKoreanWon,
  reassignRider,
} from '@bozone/shared';
import type { CoverageMasterItem, InsurancePolicy, InsuranceRider } from '@bozone/shared';
import { calculatePolicyPayments, generateId, runThreeStagePipeline, type PipelinePreviewBundle } from '../lib/engine';
interface PolicyRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerId: string;
  masterDB: CoverageMasterItem[];
  onRegisterNormalizedPolicy: (policy: InsurancePolicy) => void;
}

export const PolicyRegisterModal: React.FC<PolicyRegisterModalProps> = ({
  isOpen,
  onClose,
  customerId,
  masterDB,
  onRegisterNormalizedPolicy,
}) => {
  const [rawText, setRawText] = useState<string>('');
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activePreviewTab, setActivePreviewTab] = useState<'stage3' | 'stage1'>('stage3');

  const [pipelineBundle, setPipelineBundle] = useState<PipelinePreviewBundle | null>(null);
  const [draftPolicy, setDraftPolicy] = useState<InsurancePolicy | null>(null);

  const groupedMasterOptions = useMemo(() => {
    return COVERAGE_GROUPS.map((groupName) => ({
      groupName,
      items: masterDB.filter((m) => m.categoryGroup === groupName),
    }));
  }, [masterDB]);

  if (!isOpen) return null;

  const handleLoadSample = (sampleText: string) => {
    setRawText(sampleText);
    setErrorMessage(null);
    setPipelineBundle(null);
    setDraftPolicy(null);
  };

  const handleRunPipeline = (registerImmediately = false) => {
    if (!rawText.trim()) {
      setErrorMessage('보장분석 또는 보험 증권 복사 텍스트를 붙여넣어 주세요.');
      return;
    }

    setIsParsing(true);
    setErrorMessage(null);
    try {
      const bundle = runThreeStagePipeline(rawText, customerId, masterDB);
      if (registerImmediately) {
        onRegisterNormalizedPolicy(bundle.stage3Normalized);
        setRawText('');
        setPipelineBundle(null);
        setDraftPolicy(null);
        onClose();
        return;
      }
      setPipelineBundle(bundle);
      setDraftPolicy(bundle.stage3Normalized);
      setActivePreviewTab('stage3');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '파이프라인 실행 중 오류가 발생했습니다.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleUpdateHeader = (
    updates: Partial<
      Pick<InsurancePolicy, 'productName' | 'renewalType' | 'startDate' | 'endDate' | 'paymentYears' | 'monthlyPremium'>
    >,
  ) => {
    if (!draftPolicy) return;
    const next = { ...draftPolicy, ...updates };
    const recalc = calculatePolicyPayments(next.startDate, next.paymentYears, next.monthlyPremium);
    next.paidAmount = recalc.paidAmount;
    next.remainingAmount = recalc.remainingAmount;
    setDraftPolicy(next);
  };

  const handleSwapRiderStandardCode = (riderId: string, nextCode: string) => {
    if (!draftPolicy) return;
    setDraftPolicy({
      ...draftPolicy,
      riders: draftPolicy.riders.map((r) => (r.riderId === riderId ? reassignRider(r, nextCode, masterDB, true) : r)),
    });
  };

  const handleUpdateDraftRider = (riderId: string, updates: Partial<InsuranceRider>) => {
    if (!draftPolicy) return;
    setDraftPolicy({
      ...draftPolicy,
      riders: draftPolicy.riders.map((r) => (r.riderId === riderId ? { ...r, ...updates } : r)),
    });
  };

  const handleDeleteDraftRider = (riderId: string) => {
    if (!draftPolicy) return;
    setDraftPolicy({
      ...draftPolicy,
      riders: draftPolicy.riders.filter((r) => r.riderId !== riderId),
    });
  };

  const handleAddDraftRider = () => {
    if (!draftPolicy) return;
    const defaultMaster = masterDB[0];
    const newRider: InsuranceRider = {
      riderId: generateId('rid'),
      isMatched: Boolean(defaultMaster),
      isIncludedInCalc: Boolean(defaultMaster),
      standardCode: defaultMaster ? defaultMaster.standardCode : UNCLASSIFIED_CODE,
      categoryGroup: defaultMaster ? defaultMaster.categoryGroup : '미분류/기타',
      riderName: defaultMaster ? defaultMaster.standardName : '수동 추가 특약',
      originalRawName: '직접 추가 항목',
      coverageAmount: defaultMaster ? defaultMaster.recommendedAmount : 10000000,
      coverageDisplayText: formatKoreanWon(defaultMaster ? defaultMaster.recommendedAmount : 10000000),
      renewalType: draftPolicy.renewalType,
    };
    setDraftPolicy({
      ...draftPolicy,
      riders: [...draftPolicy.riders, newRider],
    });
  };

  const handleConfirmRegister = () => {
    if (!draftPolicy) return;
    onRegisterNormalizedPolicy(draftPolicy);
    setRawText('');
    setPipelineBundle(null);
    setDraftPolicy(null);
    onClose();
  };

  const matchedCount = draftPolicy ? draftPolicy.riders.filter((r) => r.isMatched).length : 0;
  const unclassifiedCount = draftPolicy ? draftPolicy.riders.length - matchedCount : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pipeline-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* 모달 헤더 */}
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <h2 id="pipeline-modal-title" className="text-base font-extrabold text-slate-900">
                3-Stage 증권 파싱 &amp; 스태틱 마스터 DB 데이터 갈이 엔진
              </h2>
              <p className="text-xs text-slate-500">
                [Stage 1] Raw 오브젝트 분해 → [Stage 2] 10대 그룹 113개 스태틱 DB 매칭 → [Stage 3] 표준 보장 데이터
                갈이(치환)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-700">
              <Cpu className="w-3.5 h-3.5 text-blue-600" />
              규칙 기반 파서
            </span>

            <button
              type="button"
              onClick={onClose}
              disabled={isParsing}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 모달 본문 */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* 좌측: 원문 텍스트 입력 & 샘플 */}
            <div className="lg:col-span-5 space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 text-blue-600" />
                    검증용 증권 복사본 샘플 (클릭 시 입력)
                  </span>
                  {rawText && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setPipelineBundle(null);
                        setDraftPolicy(null);
                        setErrorMessage(null);
                      }}
                      className="text-[11px] text-slate-400 hover:text-rose-600"
                    >
                      초기화
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {SAMPLE_POLICY_TEXTS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => handleLoadSample(sample.rawText)}
                      className="w-full text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition-all flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">{sample.label}</div>
                        <div className="text-[10px] text-slate-500 truncate">{sample.sourceType}</div>
                      </div>
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md shrink-0">
                        불러오기
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="raw-policy-textarea" className="block text-xs font-bold text-slate-700 mb-1">
                  보장분석 / 보험 증권 복사 텍스트
                </label>
                <textarea
                  id="raw-policy-textarea"
                  rows={12}
                  value={rawText}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={`예시:\n(무) 내Mom대로 보장보험2401\n증권번호 2024-0299182\n해지2024.02.23 ~ 2095.02.23\n(매월납, 20년)\n38140원\n\n뇌혈관질환 진단비 | 갱신형 뇌혈관질환진단비 | 2,000만원 | 해지\n통합암 진단비 | 갱신형 통합암진단비(유사암제외)(15대특정암진단비) | 5,000만원 | 해지`}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-3 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none font-mono leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleRunPipeline(false)}
                  disabled={isParsing || !rawText.trim()}
                  className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-extrabold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  {isParsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      데이터 갈이 중...
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="w-4 h-4" />
                      데이터 갈이 결과 검수
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleRunPipeline(true)}
                  disabled={isParsing || !rawText.trim()}
                  className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-extrabold shadow-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  원클릭 즉시 파싱·등록
                </button>
              </div>

              {errorMessage && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>

            {/* 우측: 3-Stage 데이터 갈이 전·후 비교 및 인라인 검수 */}
            <div className="lg:col-span-7">
              {!draftPolicy || !pipelineBundle ? (
                <div className="min-h-[420px] rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 p-8 flex flex-col items-center justify-center text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center">
                    <Database className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 max-w-md">
                    <h3 className="text-sm font-extrabold text-slate-800">
                      스태틱 마스터 DB(113개 표준 보장) 데이터 갈이 대기 중
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      좌측에 원문을 붙여넣고 <strong>[데이터 갈이 결과 검수]</strong>를 클릭하면, Stage 1 Raw 분해
                      오브젝트와 Stage 3 표준 치환 결과를 즉시 비교·수정할 수 있습니다.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-blue-200 bg-blue-50/30 p-4 space-y-3.5">
                  {/* 상단 Stage 전환 탭 */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setActivePreviewTab('stage3')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                          activePreviewTab === 'stage3' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Database className="w-3.5 h-3.5" />
                        [Stage 3] 데이터 갈이 완료 ({matchedCount}건 매칭 / 미분류 {unclassifiedCount}건)
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivePreviewTab('stage1')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                          activePreviewTab === 'stage1'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        [Stage 1] Raw 분해 JSON 확인
                      </button>
                    </div>

                    <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-[11px] font-extrabold">
                      초기 상태: 유지 (원문 &apos;해지&apos; 무관 고정)
                    </span>
                  </div>

                  {pipelineBundle.warnings.length > 0 && (
                    <ul className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-semibold text-amber-800 space-y-0.5 list-disc list-inside">
                      {pipelineBundle.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}

                  {activePreviewTab === 'stage1' ? (
                    <div className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono overflow-x-auto max-h-[430px] overflow-y-auto space-y-2">
                      <div className="text-emerald-400 font-sans text-[11px] font-bold">
                        // [Stage 1] RawParsedPolicy (규칙 기반 파서)
                      </div>
                      <pre className="whitespace-pre-wrap leading-relaxed text-[11px]">
                        {JSON.stringify(pipelineBundle.stage1Raw, null, 2)}
                      </pre>
                    </div>
                  ) : (
                    <>
                      {/* 정규화된 보험 기본정보 & 납입금 자동 산식 결과 */}
                      <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <div className="sm:col-span-9">
                            <label className="text-[10px] font-semibold text-slate-400 block">
                              상품명 (증권번호 상단 추출)
                            </label>
                            <input
                              type="text"
                              value={draftPolicy.productName}
                              onChange={(e) => handleUpdateHeader({ productName: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1 font-extrabold text-slate-900 focus:border-blue-500 outline-none"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-semibold text-slate-400 block">주계약 갱신구분</label>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateHeader({
                                  renewalType:
                                    draftPolicy.renewalType === RenewalType.NON_RENEWAL
                                      ? RenewalType.RENEWAL
                                      : RenewalType.NON_RENEWAL,
                                })
                              }
                              className={`w-full py-1.5 rounded-lg text-xs font-extrabold border ${
                                draftPolicy.renewalType === RenewalType.RENEWAL
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {draftPolicy.renewalType}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="text-[10px] text-slate-400 block">가입일자</label>
                            <input
                              type="text"
                              value={draftPolicy.startDate}
                              onChange={(e) => handleUpdateHeader({ startDate: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-semibold text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">만기일자</label>
                            <input
                              type="text"
                              value={draftPolicy.endDate}
                              onChange={(e) => handleUpdateHeader({ endDate: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-semibold text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">납입년수(년)</label>
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={draftPolicy.paymentYears}
                              onChange={(e) =>
                                handleUpdateHeader({
                                  paymentYears: Math.max(1, Number(e.target.value) || 20),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-bold text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">월 납입금액(원)</label>
                            <input
                              type="number"
                              min={0}
                              value={draftPolicy.monthlyPremium}
                              onChange={(e) =>
                                handleUpdateHeader({
                                  monthlyPremium: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-extrabold text-blue-700"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-600">
                          <span>
                            기납입 금액(월납×경과월수):{' '}
                            <strong className="text-slate-900">{formatExactWon(draftPolicy.paidAmount)}</strong>
                          </span>
                          <span>
                            앞으로 납입할 금액:{' '}
                            <strong className="text-slate-900">{formatExactWon(draftPolicy.remainingAmount)}</strong>
                          </span>
                        </div>
                      </div>

                      {/* 데이터 갈이된 특약 리스트 */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-slate-900">
                            데이터 갈이 완료 특약 목록 ({draftPolicy.riders.length}건)
                          </span>
                          <button
                            type="button"
                            onClick={handleAddDraftRider}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-[11px] font-bold text-blue-700 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" />
                            특약 추가
                          </button>
                        </div>

                        <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                          {draftPolicy.riders.map((rider) => {
                            const manWonVal = Number((rider.coverageAmount / 10000).toFixed(2));
                            const masterInfo = masterDB.find((m) => m.standardCode === rider.standardCode);

                            return (
                              <div
                                key={rider.riderId}
                                className={`rounded-xl border p-2.5 space-y-1.5 ${
                                  rider.isMatched ? 'bg-white border-slate-200' : 'bg-amber-50/50 border-amber-200'
                                }`}
                              >
                                {/* 1행: 표준코드 뱃지 + 갱신구분 + 치환된 표준 특약명(수정가능) + 보장금액(만원) + 삭제 */}
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`shrink-0 px-1.5 py-1 rounded text-[10px] font-mono font-extrabold ${
                                      rider.isMatched ? 'bg-blue-600 text-white' : 'bg-amber-200 text-amber-900'
                                    }`}
                                  >
                                    {rider.standardCode}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateDraftRider(rider.riderId, {
                                        renewalType:
                                          rider.renewalType === RenewalType.NON_RENEWAL
                                            ? RenewalType.RENEWAL
                                            : RenewalType.NON_RENEWAL,
                                      })
                                    }
                                    className={`shrink-0 px-1.5 py-1 rounded text-[10px] font-bold border ${
                                      rider.renewalType === RenewalType.RENEWAL
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}
                                  >
                                    {rider.renewalType}
                                  </button>

                                  <input
                                    type="text"
                                    value={rider.riderName}
                                    onChange={(e) =>
                                      handleUpdateDraftRider(rider.riderId, {
                                        riderName: e.target.value,
                                      })
                                    }
                                    className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900 focus:border-blue-500 outline-none"
                                  />

                                  <div className="relative w-24 shrink-0 flex items-center">
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={manWonVal}
                                      onChange={(e) => {
                                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                                        const krw = Math.round(val * 10000);
                                        handleUpdateDraftRider(rider.riderId, {
                                          coverageAmount: krw,
                                          coverageDisplayText: formatKoreanWon(krw),
                                        });
                                      }}
                                      className="w-full rounded-lg border border-slate-200 bg-white pl-2 pr-7 py-1 text-right text-xs font-extrabold text-slate-900"
                                    />
                                    <span className="absolute right-2 text-[10px] text-slate-400">만원</span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDraftRider(rider.riderId)}
                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600"
                                    title="특약 삭제"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {/* 2행: 수동 데이터 갈이 드롭다운(113개 스태틱 DB) + 원문 특약명 보존 표시 */}
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      value={rider.standardCode}
                                      onChange={(e) => handleSwapRiderStandardCode(rider.riderId, e.target.value)}
                                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold outline-none max-w-[270px] ${
                                        rider.isMatched
                                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                                          : 'border-amber-300 bg-white text-amber-800'
                                      }`}
                                    >
                                      <option value={UNCLASSIFIED_CODE}>
                                        [UNCLASSIFIED] 미분류/기타 (리포트 합산 제외)
                                      </option>
                                      {groupedMasterOptions.map((grp) => (
                                        <optgroup key={grp.groupName} label={`■ ${grp.groupName}`}>
                                          {grp.items.map((item) => (
                                            <option key={item.standardCode} value={item.standardCode}>
                                              [{item.standardCode}] {item.standardName}
                                            </option>
                                          ))}
                                        </optgroup>
                                      ))}
                                    </select>

                                    {masterInfo?.calcMethod === 'MAX_PER_POLICY' && (
                                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-extrabold">
                                        증권내 최댓값 1개만 인정
                                      </span>
                                    )}
                                  </div>

                                  <span className="text-slate-400 truncate max-w-[250px]" title={rider.originalRawName}>
                                    원문: {rider.originalRawName} ({formatKoreanWon(rider.coverageAmount)})
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 모달 푸터 */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500">
            미분류(<code className="font-mono text-amber-700">UNCLASSIFIED</code>) 특약은 1페이지 리포트 오염 방지를
            위해 합산에서 자동 제외됩니다.
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isParsing}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleConfirmRegister}
              disabled={!draftPolicy}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-extrabold shadow-xs flex items-center gap-1.5 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              데이터 갈이 완료본 보험 등록 ({matchedCount}건 매칭)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
