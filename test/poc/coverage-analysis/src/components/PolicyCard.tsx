import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  BookmarkPlus,
  Calendar,
  Edit3,
  Check,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  COVERAGE_GROUPS,
  PolicyStatus,
  RenewalType,
  UNCLASSIFIED_CODE,
  UNCLASSIFIED_GROUP,
  formatExactWon,
  formatKoreanWon,
} from '@bozone/shared';
import type { CoverageMasterItem, InsurancePolicy, InsuranceRider } from '@bozone/shared';
import { calculatePolicyPayments, generateId } from '../lib/engine';
interface PolicyCardProps {
  policy: InsurancePolicy;
  masterDB: CoverageMasterItem[];
  forceExpandSignal?: { expanded: boolean; version: number };
  onChangeStatus: (policyId: string, status: PolicyStatus) => void;
  onUpdatePolicyMeta: (
    policyId: string,
    updates: Partial<
      Pick<
        InsurancePolicy,
        | 'productName'
        | 'renewalType'
        | 'startDate'
        | 'endDate'
        | 'paymentYears'
        | 'monthlyPremium'
        | 'paidAmount'
        | 'remainingAmount'
      >
    >,
  ) => void;
  onDeletePolicy: (policyId: string) => void;
  onUpdateRider: (policyId: string, riderId: string, updates: Partial<InsuranceRider>) => void;
  onManualSwapRiderMaster: (policyId: string, riderId: string, targetStandardCode: string) => void;
  onAddRider: (policyId: string, newRider: InsuranceRider) => void;
  onDeleteRider: (policyId: string, riderId: string) => void;
  onQuickAddKeywordToMaster: (standardCode: string, keyword: string) => void;
}

const STATUS_OPTIONS: PolicyStatus[] = [PolicyStatus.ACTIVE, PolicyStatus.RECOMMENDED, PolicyStatus.TERMINATED];

export const PolicyCard: React.FC<PolicyCardProps> = ({
  policy,
  masterDB,
  forceExpandSignal,
  onChangeStatus,
  onUpdatePolicyMeta,
  onDeletePolicy,
  onUpdateRider,
  onManualSwapRiderMaster,
  onAddRider,
  onDeleteRider,
  onQuickAddKeywordToMaster,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [isEditingMeta, setIsEditingMeta] = useState<boolean>(false);
  const [metaDraft, setMetaDraft] = useState({
    productName: policy.productName,
    renewalType: policy.renewalType || RenewalType.NON_RENEWAL,
    startDate: policy.startDate,
    endDate: policy.endDate,
    paymentYears: policy.paymentYears || 20,
    monthlyPremium: policy.monthlyPremium,
    paidAmount: policy.paidAmount,
    remainingAmount: policy.remainingAmount,
  });

  useEffect(() => {
    if (forceExpandSignal && forceExpandSignal.version > 0) {
      setIsExpanded(forceExpandSignal.expanded);
    }
  }, [forceExpandSignal]);

  const groupedMasterOptions = useMemo(() => {
    return COVERAGE_GROUPS.map((groupName) => ({
      groupName,
      items: masterDB.filter((m) => m.categoryGroup === groupName),
    }));
  }, [masterDB]);

  // 동일 증권 내 MAX_PER_POLICY 중복 특약 식별 (최댓값 1개만 합산 인정 표시용)
  const maxPerPolicyWinnerIds = useMemo(() => {
    const winners = new Map<string, string>();
    const maxAmounts = new Map<string, number>();

    for (const r of policy.riders) {
      const m = masterDB.find((item) => item.standardCode === r.standardCode);
      if (m?.calcMethod === 'MAX_PER_POLICY') {
        const curMax = maxAmounts.get(r.standardCode) ?? -1;
        if (r.coverageAmount > curMax) {
          maxAmounts.set(r.standardCode, r.coverageAmount);
          winners.set(r.standardCode, r.riderId);
        }
      }
    }
    return winners;
  }, [policy.riders, masterDB]);

  const matchedCount = policy.riders.filter((r) => r.isMatched && r.standardCode !== UNCLASSIFIED_CODE).length;
  const unclassifiedCount = policy.riders.length - matchedCount;

  const renewalRiderCount = policy.riders.filter((r) => r.renewalType === RenewalType.RENEWAL).length;

  const isTerminated = policy.status === PolicyStatus.TERMINATED;
  const isRecommended = policy.status === PolicyStatus.RECOMMENDED;
  const policyRenewal = policy.renewalType || RenewalType.NON_RENEWAL;

  const cardBorderClass = isTerminated
    ? 'border-slate-200 bg-slate-50/80 opacity-75'
    : isRecommended
      ? 'border-indigo-300 bg-white ring-2 ring-indigo-500/10 shadow-xs'
      : 'border-slate-200 bg-white shadow-2xs hover:border-blue-300';

  const handleTogglePolicyRenewal = () => {
    const nextType = policyRenewal === RenewalType.NON_RENEWAL ? RenewalType.RENEWAL : RenewalType.NON_RENEWAL;
    onUpdatePolicyMeta(policy.policyId, { renewalType: nextType });
  };

  const handleSaveMeta = () => {
    const safeMonthly = Math.max(0, Number(metaDraft.monthlyPremium) || 0);
    const safeYears = Math.max(1, Number(metaDraft.paymentYears) || 20);
    onUpdatePolicyMeta(policy.policyId, {
      productName: metaDraft.productName.trim() || policy.productName,
      renewalType: metaDraft.renewalType,
      startDate: metaDraft.startDate.trim() || policy.startDate,
      endDate: metaDraft.endDate.trim() || policy.endDate,
      paymentYears: safeYears,
      monthlyPremium: safeMonthly,
      paidAmount: Math.max(0, Number(metaDraft.paidAmount) || 0),
      remainingAmount: Math.max(0, Number(metaDraft.remainingAmount) || 0),
    });
    setIsEditingMeta(false);
  };

  const handleRecalcMetaByFormula = () => {
    const calc = calculatePolicyPayments(metaDraft.startDate, metaDraft.paymentYears, metaDraft.monthlyPremium);
    setMetaDraft((prev) => ({
      ...prev,
      paidAmount: calc.paidAmount,
      remainingAmount: calc.remainingAmount,
    }));
  };

  const handleAddBlankRider = () => {
    const newRider: InsuranceRider = {
      riderId: generateId('rid'),
      isMatched: false,
      isIncludedInCalc: false,
      standardCode: UNCLASSIFIED_CODE,
      categoryGroup: UNCLASSIFIED_GROUP,
      riderName: '새 특약 선택 또는 입력',
      originalRawName: '수동 추가 특약',
      coverageAmount: 10000000,
      coverageDisplayText: '1,000만원',
      renewalType: policyRenewal,
    };
    onAddRider(policy.policyId, newRider);
    setIsExpanded(true);
  };

  return (
    <div className={`rounded-2xl border transition-all flex flex-col overflow-hidden ${cardBorderClass}`}>
      {/* 상단 상태 컬러 스트라이프 */}
      <div
        className={`h-1.5 w-full ${isTerminated ? 'bg-slate-300' : isRecommended ? 'bg-indigo-600' : 'bg-blue-600'}`}
      />

      {/* 카드 본문 */}
      <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
        <div className="space-y-2.5">
          {/* 1행: 상태 변경 탭 + 갱신/비갱신 뱃지 + 편집/삭제 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/80"
              role="group"
              aria-label="보험 상태 변경"
            >
              {STATUS_OPTIONS.map((statusOption) => {
                const selected = policy.status === statusOption;
                let activeStyle = 'text-slate-500 hover:text-slate-800';
                if (selected) {
                  if (statusOption === PolicyStatus.ACTIVE) {
                    activeStyle = 'bg-blue-600 text-white shadow-2xs';
                  } else if (statusOption === PolicyStatus.RECOMMENDED) {
                    activeStyle = 'bg-indigo-600 text-white shadow-2xs';
                  } else {
                    activeStyle = 'bg-rose-600 text-white shadow-2xs';
                  }
                }
                return (
                  <button
                    key={statusOption}
                    type="button"
                    onClick={() => onChangeStatus(policy.policyId, statusOption)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${activeStyle}`}
                  >
                    {statusOption === PolicyStatus.RECOMMENDED ? '권유(제안)' : statusOption}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleTogglePolicyRenewal}
                title="클릭하여 주계약 비갱신/갱신형 전환"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                  policyRenewal === RenewalType.RENEWAL
                    ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                {policyRenewal === RenewalType.RENEWAL ? (
                  <RefreshCw className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3" />
                )}
                {policyRenewal}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMetaDraft({
                    productName: policy.productName,
                    renewalType: policyRenewal,
                    startDate: policy.startDate,
                    endDate: policy.endDate,
                    paymentYears: policy.paymentYears || 20,
                    monthlyPremium: policy.monthlyPremium,
                    paidAmount: policy.paidAmount,
                    remainingAmount: policy.remainingAmount,
                  });
                  setIsEditingMeta((prev) => !prev);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                title="상품 기본정보 수정"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeletePolicy(policy.policyId)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                title="보험 삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 상품 정보 표시 또는 인라인 수정 */}
          {isEditingMeta ? (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">보험 상품명</label>
                <input
                  type="text"
                  value={metaDraft.productName}
                  onChange={(e) => setMetaDraft((p) => ({ ...p, productName: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">가입일자</label>
                  <input
                    type="text"
                    value={metaDraft.startDate}
                    onChange={(e) => setMetaDraft((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">만기일자</label>
                  <input
                    type="text"
                    value={metaDraft.endDate}
                    onChange={(e) => setMetaDraft((p) => ({ ...p, endDate: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">납입년수</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={metaDraft.paymentYears}
                    onChange={(e) =>
                      setMetaDraft((p) => ({
                        ...p,
                        paymentYears: Number(e.target.value) || 20,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-slate-800 font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">월 납입금(원)</label>
                  <input
                    type="number"
                    value={metaDraft.monthlyPremium}
                    onChange={(e) =>
                      setMetaDraft((p) => ({
                        ...p,
                        monthlyPremium: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">기납입금(원)</label>
                  <input
                    type="number"
                    value={metaDraft.paidAmount}
                    onChange={(e) =>
                      setMetaDraft((p) => ({
                        ...p,
                        paidAmount: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">향후 납입금(원)</label>
                  <input
                    type="number"
                    value={metaDraft.remainingAmount}
                    onChange={(e) =>
                      setMetaDraft((p) => ({
                        ...p,
                        remainingAmount: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-slate-700"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleRecalcMetaByFormula}
                  className="text-[11px] font-semibold text-blue-600 hover:underline"
                >
                  경과월수 기준 자동 재계산
                </button>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsEditingMeta(false)}
                    className="px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-200/70"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMeta}
                    className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    저장
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                {isRecommended && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">
                    신규제안
                  </span>
                )}
                {policyRenewal === RenewalType.NON_RENEWAL && renewalRiderCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                    갱신특약 {renewalRiderCount}건 포함
                  </span>
                )}
                {unclassifiedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                    미분류 {unclassifiedCount}건(합산제외)
                  </span>
                )}
              </div>
              <h3
                className={`text-sm font-extrabold leading-snug line-clamp-2 ${
                  isTerminated ? 'line-through text-slate-400' : 'text-slate-900'
                }`}
              >
                {policy.productName}
              </h3>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-slate-400" />
                  {policy.startDate} ~ {policy.endDate}
                </span>
                <span className="text-slate-300">|</span>
                <span className="font-semibold text-slate-600">{policy.paymentYears || 20}년납</span>
              </div>
            </div>
          )}
        </div>

        {/* 납입금 3분할 요약 박스 */}
        {!isEditingMeta && (
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-100 p-2.5 text-xs">
            <div>
              <span className="text-[10px] text-slate-400 block">월 납입금액</span>
              <span
                className={`font-extrabold text-xs sm:text-sm ${
                  isTerminated ? 'text-slate-400 line-through' : isRecommended ? 'text-indigo-700' : 'text-blue-700'
                }`}
              >
                {formatExactWon(policy.monthlyPremium)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">기납입 금액</span>
              <span className="font-semibold text-slate-700">{formatKoreanWon(policy.paidAmount)}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">앞으로 납입</span>
              <span className="font-semibold text-slate-700">{formatKoreanWon(policy.remainingAmount)}</span>
            </div>
          </div>
        )}
      </div>

      {/* 접기/펼치기 아코디언 푸터 바 */}
      <div className="px-4 py-2.5 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-blue-600 transition-colors"
        >
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-blue-600" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
          <span>{isExpanded ? '특약 내용 접기' : `특약 내용 펼치기 (${policy.riders.length}건)`}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-blue-100/80 text-blue-700 font-semibold">
            데이터갈이 {matchedCount}/{policy.riders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={handleAddBlankRider}
          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 inline-flex items-center gap-0.5"
        >
          <Plus className="w-3.5 h-3.5" />
          특약추가
        </button>
      </div>

      {/* 펼쳐진 경우에만 데이터 갈이된 특약 인라인 수정 목록 노출 */}
      {isExpanded && (
        <div className="p-3 bg-white border-t border-slate-100 space-y-2 max-h-[420px] overflow-y-auto">
          {policy.riders.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-400">
              등록된 특약이 없습니다. [+ 특약추가] 버튼으로 특약을 입력해 보세요.
            </div>
          ) : (
            policy.riders.map((rider) => {
              const matchedMaster = masterDB.find((m) => m.standardCode === rider.standardCode);
              const isMatched = Boolean(matchedMaster) && rider.standardCode !== UNCLASSIFIED_CODE;
              const manWonAmount = Number((rider.coverageAmount / 10000).toFixed(2));
              const riderRenewal = rider.renewalType || RenewalType.NON_RENEWAL;

              // 동일 증권 내 MAX_PER_POLICY 중복 여부 확인
              const isMaxPerPolicyItem = matchedMaster?.calcMethod === 'MAX_PER_POLICY';
              const isMaxWinner =
                !isMaxPerPolicyItem || maxPerPolicyWinnerIds.get(rider.standardCode) === rider.riderId;

              const rawKeywordCandidate = (rider.originalRawName || rider.riderName)
                .replace(/^\(무\)|^무배당|갱신형|\s+/g, '')
                .slice(0, 14);
              const canQuickSaveKeyword =
                matchedMaster &&
                rawKeywordCandidate.length >= 2 &&
                !matchedMaster.includeKeywords.some((kw) =>
                  rawKeywordCandidate.toLowerCase().includes(kw.replace(/\s+/g, '').toLowerCase()),
                );

              return (
                <div
                  key={rider.riderId}
                  className={`rounded-xl border p-2.5 transition-colors space-y-1.5 ${
                    !isMatched
                      ? 'border-amber-200 bg-amber-50/30'
                      : !isMaxWinner
                        ? 'border-purple-200 bg-purple-50/30 opacity-80'
                        : 'border-slate-200/90 bg-slate-50/40 hover:border-blue-300'
                  }`}
                >
                  {/* 1행: 표준코드 + 비갱신/갱신 토글 + 표준 특약명 수정 + 보장금액(만원) 수정 + 삭제 */}
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`shrink-0 px-1.5 py-1 rounded text-[10px] font-mono font-extrabold ${
                        isMatched ? 'bg-slate-800 text-white' : 'bg-amber-200 text-amber-900'
                      }`}
                      title={`표준 보장코드: ${rider.standardCode} (${rider.categoryGroup})`}
                    >
                      {rider.standardCode === UNCLASSIFIED_CODE ? '미분류' : rider.standardCode}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRider(policy.policyId, rider.riderId, {
                          renewalType:
                            riderRenewal === RenewalType.NON_RENEWAL ? RenewalType.RENEWAL : RenewalType.NON_RENEWAL,
                        })
                      }
                      title="클릭하여 특약 비갱신/갱신형 전환"
                      className={`shrink-0 px-1.5 py-1 rounded text-[10px] font-extrabold border transition-colors ${
                        riderRenewal === RenewalType.RENEWAL
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {riderRenewal}
                    </button>

                    <input
                      type="text"
                      value={rider.riderName}
                      onChange={(e) =>
                        onUpdateRider(policy.policyId, rider.riderId, {
                          riderName: e.target.value,
                        })
                      }
                      aria-label="특약명 수정"
                      placeholder="표준 특약명 입력"
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900 focus:border-blue-500 outline-none"
                    />

                    <div className="relative w-24 shrink-0 flex items-center">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={manWonAmount}
                        onChange={(e) => {
                          const val = Math.max(0, parseFloat(e.target.value) || 0);
                          const krw = Math.round(val * 10000);
                          onUpdateRider(policy.policyId, rider.riderId, {
                            coverageAmount: krw,
                            coverageDisplayText: formatKoreanWon(krw),
                          });
                        }}
                        aria-label="보장금액 만원 단위 수정"
                        className="w-full rounded-lg border border-slate-200 bg-white pl-2 pr-7 py-1 text-right text-xs font-extrabold text-slate-900 focus:border-blue-500 outline-none"
                      />
                      <span className="absolute right-2 text-[10px] text-slate-400 font-medium pointer-events-none">
                        만원
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteRider(policy.policyId, rider.riderId)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                      title="특약 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* 2행: 수동 데이터 갈이(스태틱 DB 113개 선택) + MAX 중복 안내 + 원문 특약명 보존 서브텍스트 */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <div className="flex items-center gap-1 flex-1 min-w-[180px]">
                      <select
                        value={rider.standardCode || UNCLASSIFIED_CODE}
                        onChange={(e) => onManualSwapRiderMaster(policy.policyId, rider.riderId, e.target.value)}
                        aria-label="스태틱 마스터 DB 수동 데이터 갈이"
                        className={`max-w-[220px] rounded-md border px-1.5 py-0.5 text-[11px] font-semibold outline-none transition-colors ${
                          isMatched
                            ? 'border-blue-200 bg-blue-50/70 text-blue-800'
                            : 'border-amber-300 bg-white text-amber-800'
                        }`}
                      >
                        <option value={UNCLASSIFIED_CODE}>[UNCLASSIFIED] 미분류/기타 (합산 제외)</option>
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

                      {isMaxPerPolicyItem && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${
                            isMaxWinner ? 'bg-purple-100 text-purple-800' : 'bg-slate-200 text-slate-600 line-through'
                          }`}
                          title="통합암 진단비 등은 동일 증권 내 최댓값 1개만 인정하여 중복 뻥튀기를 방지합니다."
                        >
                          {isMaxWinner ? '증권내 최대인정' : '동일증권 중복제외'}
                        </span>
                      )}

                      {canQuickSaveKeyword && matchedMaster && (
                        <button
                          type="button"
                          onClick={() => onQuickAddKeywordToMaster(matchedMaster.standardCode, rawKeywordCandidate)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-semibold shrink-0"
                          title={`'${rawKeywordCandidate}'을(를) [${matchedMaster.standardCode}] 포함 키워드에 추가`}
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          사전학습
                        </button>
                      )}
                    </div>

                    <span
                      className="text-[10px] text-slate-400 truncate max-w-[180px]"
                      title={`원문 특약명: ${rider.originalRawName} / 환산금액: ${formatKoreanWon(rider.coverageAmount)}`}
                    >
                      원문: {rider.originalRawName}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
