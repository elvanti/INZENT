import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowRightLeft,
  FilePlus2,
  Database,
  CheckCircle2,
  FileText,
  Printer,
  RotateCcw,
  ChevronsDown,
  ChevronsUp,
  Wallet,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import { INITIAL_POLICIES_BY_CUSTOMER } from '../data/samples';
import { PolicyCard } from './PolicyCard';
import { PolicyRegisterModal } from './PolicyRegisterModal';
import { ManualPolicyModal } from './ManualPolicyModal';
import { StandardRuleModal } from './StandardRuleModal';
import { OnePageReport } from './OnePageReport';

import {
  DiagnosisStatus,
  PolicyStatus,
  RenewalType,
  SAMPLE_COVERAGE_MASTER,
  UNCLASSIFIED_CODE,
  UNCLASSIFIED_GROUP,
  analyzeCoverage,
  detectRenewalType,
  formatExactWon,
  formatKoreanWon,
  reassignRider,
  rematchPolicies,
  summarizePremiums,
  validateCoverageMaster,
} from '@bozone/shared';
import type { CoverageAnalysisRow, CoverageMasterItem, InsurancePolicy, InsuranceRider } from '@bozone/shared';
import { calculatePolicyPayments } from '../lib/engine';

export interface CoverageAnalysisModuleProps {
  customerId: string;
}

const MASTER_DB_STORAGE_KEY = 'bozone_poc_coverage_master_v1';
const getPoliciesStorageKey = (customerId: string) => `bozone_poc_coverage_policies_v1_${customerId}`;

/** 이 브라우저에 저장된 고객 보험 목록. 없거나 깨졌으면 샘플. 예전 저장본의 빠진 칸은 채운다. */
function loadPolicies(customerId: string): InsurancePolicy[] {
  try {
    const saved = localStorage.getItem(getPoliciesStorageKey(customerId));
    if (saved) {
      const parsed = JSON.parse(saved) as InsurancePolicy[];
      if (Array.isArray(parsed)) {
        return parsed.map((pol) => ({
          ...pol,
          paymentYears: pol.paymentYears || 20,
          renewalType: pol.renewalType || detectRenewalType(pol.productName, RenewalType.NON_RENEWAL),
          riders: (pol.riders || []).map((r) => {
            const standardCode = r.standardCode || UNCLASSIFIED_CODE;
            return {
              ...r,
              standardCode,
              categoryGroup: r.categoryGroup || UNCLASSIFIED_GROUP,
              isMatched: Boolean(r.isMatched && standardCode !== UNCLASSIFIED_CODE),
              isIncludedInCalc: Boolean(r.isIncludedInCalc && standardCode !== UNCLASSIFIED_CODE),
              originalRawName: r.originalRawName || r.riderName,
              renewalType:
                r.renewalType || detectRenewalType(r.originalRawName || r.riderName, RenewalType.NON_RENEWAL),
            };
          }),
        }));
      }
    }
  } catch {
    // 깨진 저장본은 버리고 샘플로 시작한다.
  }
  return samplePolicies(customerId);
}

/** 샘플 보험. 납입금은 오늘 기준으로 다시 계산한다(샘플에 적힌 값은 만든 날 기준이라). */
function samplePolicies(customerId: string): InsurancePolicy[] {
  return (INITIAL_POLICIES_BY_CUSTOMER[customerId] ?? []).map((p) => {
    const { paidAmount, remainingAmount } = calculatePolicyPayments(p.startDate, p.paymentYears, p.monthlyPremium);
    return { ...p, paidAmount, remainingAmount };
  });
}

type StatusFilter = 'ALL' | PolicyStatus;

export const CoverageAnalysisModule: React.FC<CoverageAnalysisModuleProps> = ({ customerId }) => {
  const [masterDB, setMasterDB] = useState<CoverageMasterItem[]>(() => {
    try {
      const saved = localStorage.getItem(MASTER_DB_STORAGE_KEY);
      if (saved) {
        const { master, issues } = validateCoverageMaster(JSON.parse(saved));
        if (master.length > 0 && issues.length === 0) return master;
      }
    } catch {
      // 저장본이 깨졌으면 샘플로 시작한다.
    }
    return [...SAMPLE_COVERAGE_MASTER];
  });

  // App 이 customerId 를 key 로 넘기므로 고객이 바뀌면 이 컴포넌트가 새로 만들어진다.
  const [policies, setPolicies] = useState<InsurancePolicy[]>(() => loadPolicies(customerId));
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [expandSignal, setExpandSignal] = useState<{
    expanded: boolean;
    version: number;
  }>({ expanded: false, version: 0 });

  const [isParseModalOpen, setIsParseModalOpen] = useState<boolean>(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [isMasterDBModalOpen, setIsMasterDBModalOpen] = useState<boolean>(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(getPoliciesStorageKey(customerId), JSON.stringify(policies));
    } catch {
      // ignore
    }
  }, [customerId, policies]);

  useEffect(() => {
    try {
      localStorage.setItem(MASTER_DB_STORAGE_KEY, JSON.stringify(masterDB));
    } catch {
      // ignore
    }
  }, [masterDB]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // 1) 3-Stage 파이프라인으로 데이터 갈이가 완료된 보험 등록
  const handleRegisterNormalizedPolicy = (normalizedPolicy: InsurancePolicy) => {
    setPolicies((prev) => [normalizedPolicy, ...prev]);
    const matchedCnt = normalizedPolicy.riders.filter((r) => r.isMatched).length;
    showToast(
      `'${normalizedPolicy.productName}' 등록 완료 (특약 ${normalizedPolicy.riders.length}건 중 ${matchedCnt}건 스태틱 DB 데이터 갈이 완료)`,
    );
  };

  // 2) 신규 가입제안(권유) / 보유보험 직접 등록
  const handleRegisterManualPolicy = (newPolicy: InsurancePolicy) => {
    setPolicies((prev) => [newPolicy, ...prev]);
    showToast(`'${newPolicy.productName}' (${newPolicy.status}) 상품이 등록되었습니다.`);
  };

  const handleChangePolicyStatus = (policyId: string, status: PolicyStatus) => {
    setPolicies((prev) => prev.map((p) => (p.policyId === policyId ? { ...p, status } : p)));
  };

  const handleUpdatePolicyMeta = (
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
  ) => {
    setPolicies((prev) => prev.map((p) => (p.policyId === policyId ? { ...p, ...updates } : p)));
  };

  const handleDeletePolicy = (policyId: string) => {
    setPolicies((prev) => prev.filter((p) => p.policyId !== policyId));
    showToast('보험 카드가 삭제되었습니다.');
  };

  const handleUpdateRider = (policyId: string, riderId: string, updates: Partial<InsuranceRider>) => {
    setPolicies((prev) =>
      prev.map((p) => {
        if (p.policyId !== policyId) return p;
        return {
          ...p,
          riders: p.riders.map((r) => (r.riderId === riderId ? { ...r, ...updates } : r)),
        };
      }),
    );
  };

  // 수동 데이터 갈이 변경 (드롭다운에서 다른 스태틱 DB 항목 선택 시 즉시 치환)
  const handleManualSwapRiderMaster = (policyId: string, riderId: string, targetStandardCode: string) => {
    setPolicies((prev) =>
      prev.map((pol) => {
        if (pol.policyId !== policyId) return pol;
        return {
          ...pol,
          riders: pol.riders.map((rider) =>
            rider.riderId === riderId ? reassignRider(rider, targetStandardCode, masterDB, true) : rider,
          ),
        };
      }),
    );
  };

  const handleAddRider = (policyId: string, newRider: InsuranceRider) => {
    setPolicies((prev) => prev.map((p) => (p.policyId === policyId ? { ...p, riders: [...p.riders, newRider] } : p)));
  };

  const handleDeleteRider = (policyId: string, riderId: string) => {
    setPolicies((prev) =>
      prev.map((p) => (p.policyId === policyId ? { ...p, riders: p.riders.filter((r) => r.riderId !== riderId) } : p)),
    );
  };

  // 카드에서 원문 키워드를 해당 스태틱 마스터 항목에 즉시 학습 추가 & 미분류 특약 자동 데이터 갈이
  const handleQuickAddKeywordToMaster = (standardCode: string, keyword: string) => {
    const cleanKw = keyword.trim();
    if (!cleanKw) return;

    const updatedDB = masterDB.map((m) => {
      if (m.standardCode !== standardCode) return m;
      if (m.includeKeywords.includes(cleanKw)) return m;
      return { ...m, includeKeywords: [...m.includeKeywords, cleanKw] };
    });

    setMasterDB(updatedDB);
    setPolicies((prev) => rematchPolicies(prev, updatedDB, { onlyUnmatched: true }));

    const target = updatedDB.find((m) => m.standardCode === standardCode);
    showToast(`'${cleanKw}' 키워드가 [${standardCode} ${target?.standardName || ''}] 마스터 사전에 추가되었습니다.`);
  };

  // 스태틱 마스터 DB 저장 및 보유 특약 전체 재매칭(데이터 갈이)
  const handleSaveMasterDB = (updatedDB: CoverageMasterItem[], reRunDataSwapOnAll: boolean) => {
    const { issues } = validateCoverageMaster(updatedDB);
    if (issues.length > 0) {
      const first = issues[0]!;
      showToast(`저장하지 못했습니다: ${first.standardCode ?? `${first.index + 1}번째 항목`} — ${first.message}`);
      return;
    }
    setMasterDB(updatedDB);
    if (reRunDataSwapOnAll) {
      setPolicies((prev) => rematchPolicies(prev, updatedDB));
      showToast('표준 보장 마스터를 저장하고 모든 특약을 다시 대조했습니다.');
    } else {
      showToast('표준 보장 마스터를 저장했습니다.');
    }
  };

  const handleResetDefaultMasterDB = () => {
    setMasterDB([...SAMPLE_COVERAGE_MASTER]);
    showToast('10대 그룹 / 113개 초기 스태틱 마스터 DB로 복원되었습니다.');
  };

  const handleResetDemoPolicies = () => {
    setPolicies(samplePolicies(customerId));
    showToast('현재 고객의 샘플 보험 데이터가 복원되었습니다.');
  };

  // 113개 스태틱 마스터 DB 전체 항목에 대한 합산 및 진단 계산
  const analysisRows: CoverageAnalysisRow[] = useMemo(() => analyzeCoverage(policies, masterDB), [policies, masterDB]);
  const premiumSummary = useMemo(() => summarizePremiums(policies), [policies]);

  const activePolicies = policies.filter((p) => p.status === PolicyStatus.ACTIVE);
  const recommendedPolicies = policies.filter((p) => p.status === PolicyStatus.RECOMMENDED);
  const terminatedPolicies = policies.filter((p) => p.status === PolicyStatus.TERMINATED);

  const { monthlyActiveTotal, monthlyRecommendedTotal } = premiumSummary;

  const keyRows = analysisRows.filter((r) => r.isKeyReportItem);
  const keyShortageCount = keyRows.filter((r) => r.diagnosis !== DiagnosisStatus.SUFFICIENT).length;

  const filteredPolicies = useMemo(() => {
    if (statusFilter === 'ALL') return policies;
    return policies.filter((p) => p.status === statusFilter);
  }, [policies, statusFilter]);

  const handleDirectPdfPrint = () => {
    setIsReportModalOpen(true);
    window.setTimeout(() => {
      window.print();
    }, 250);
  };

  return (
    <div className="w-full space-y-5">
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-3 text-xs font-semibold shadow-xl border border-slate-700 print:hidden">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 메인 카드 관리 화면 (인쇄 시 숨김) */}
      <div className="space-y-5 print:hidden">
        {/* 1. 상단 컨트롤 & 월 총 납입금 요약 바 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-extrabold">
                  3-Stage Data Pipeline
                </span>
                <span className="text-[11px] text-slate-400 font-semibold">
                  10대 그룹 · {masterDB.length}개 스태틱 마스터 DB 구동 중
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
                보유보험 데이터 갈이 카드보드 &amp; 신규 가입제안 관리
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsMasterDBModalOpen(true)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 transition-colors"
              >
                <Database className="w-3.5 h-3.5 text-slate-600" />
                스태틱 마스터 DB ({masterDB.length})
              </button>

              <button
                type="button"
                onClick={() => setIsParseModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-2xs inline-flex items-center gap-1.5 transition-colors"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                증권 파싱 &amp; 데이터 갈이 등록
              </button>

              <button
                type="button"
                onClick={() => setIsManualModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-2xs inline-flex items-center gap-1.5 transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                가입제안 / 직접 등록
              </button>

              <div className="h-6 w-px bg-slate-200 hidden sm:block mx-0.5" />

              <button
                type="button"
                onClick={() => setIsReportModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5 transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-400" />
                1페이지 리포트 &amp; PDF 출력
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-semibold text-blue-700 block">
                  현재 월 총 납입금 (유지 {activePolicies.length}건 합산)
                </span>
                <span className="text-lg sm:text-xl font-extrabold text-blue-900 mt-0.5 block">
                  {formatExactWon(monthlyActiveTotal)}
                  <span className="text-xs font-medium text-blue-600 ml-1">/ 월</span>
                </span>
              </div>
              <div className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-700 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
            </div>

            <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-3 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-semibold text-indigo-700 block">
                  가입제안(권유 {recommendedPolicies.length}건) 포함 시 예상 월 납입금
                </span>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-lg sm:text-xl font-extrabold text-indigo-900">
                    {formatExactWon(monthlyActiveTotal + monthlyRecommendedTotal)}
                  </span>
                  {monthlyRecommendedTotal > 0 && (
                    <span className="text-xs font-bold text-indigo-600">
                      (+{formatKoreanWon(monthlyRecommendedTotal)})
                    </span>
                  )}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-indigo-600/10 text-indigo-700 flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-semibold text-slate-500 block">
                  핵심 보장 진단 요약 ({keyRows.length}대 핵심지표)
                </span>
                <span className="text-sm font-extrabold text-slate-900 mt-1 block">
                  {keyShortageCount > 0 ? (
                    <span className="text-rose-600 inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      핵심 부족/미가입 {keyShortageCount}개 항목
                    </span>
                  ) : (
                    <span className="text-emerald-600">핵심 표준 보장 모두 충족</span>
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={handleDirectPdfPrint}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1 transition-colors"
                title="1페이지 리포트 즉시 PDF 인쇄창 호출"
              >
                <Printer className="w-3.5 h-3.5 text-blue-600" />
                바로 PDF 만들기
              </button>
            </div>
          </div>
        </div>

        {/* 2. 카드 상태 필터 탭 & 특약 전체 펼치기/접기 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === 'ALL' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              전체 카드 ({policies.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(PolicyStatus.ACTIVE)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === PolicyStatus.ACTIVE ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              유지 중 ({activePolicies.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(PolicyStatus.RECOMMENDED)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === PolicyStatus.RECOMMENDED
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              가입제안/권유 ({recommendedPolicies.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(PolicyStatus.TERMINATED)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === PolicyStatus.TERMINATED
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              해지 ({terminatedPolicies.length})
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {INITIAL_POLICIES_BY_CUSTOMER[customerId] && (
              <button
                type="button"
                onClick={handleResetDemoPolicies}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                샘플 초기화
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setExpandSignal((prev) => ({
                  expanded: true,
                  version: prev.version + 1,
                }))
              }
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition-colors"
            >
              <ChevronsDown className="w-3.5 h-3.5 text-blue-600" />
              특약 전체 펼치기
            </button>
            <button
              type="button"
              onClick={() =>
                setExpandSignal((prev) => ({
                  expanded: false,
                  version: prev.version + 1,
                }))
              }
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition-colors"
            >
              <ChevronsUp className="w-3.5 h-3.5 text-slate-500" />
              특약 전체 접기
            </button>
          </div>
        </div>

        {/* 3. 멀티 컬럼 보험 카드 그리드 */}
        {filteredPolicies.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
            {filteredPolicies.map((policy) => (
              <PolicyCard
                key={policy.policyId}
                policy={policy}
                masterDB={masterDB}
                forceExpandSignal={expandSignal}
                onChangeStatus={handleChangePolicyStatus}
                onUpdatePolicyMeta={handleUpdatePolicyMeta}
                onDeletePolicy={handleDeletePolicy}
                onUpdateRider={handleUpdateRider}
                onManualSwapRiderMaster={handleManualSwapRiderMaster}
                onAddRider={handleAddRider}
                onDeleteRider={handleDeleteRider}
                onQuickAddKeywordToMaster={handleQuickAddKeywordToMaster}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-10 text-center space-y-3">
            <p className="text-sm font-bold text-slate-700">등록된 보험 카드가 없습니다</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              [증권 파싱 &amp; 데이터 갈이 등록]으로 복사한 텍스트를 스태틱 마스터 DB와 매칭하여 등록하거나, [가입제안 /
              직접 등록]으로 신규 플랜을 추가해 보세요.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsParseModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                증권 파싱 &amp; 데이터 갈이 등록
              </button>
              <button
                type="button"
                onClick={() => setIsManualModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                가입제안 상품 직접 등록
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 4. 1페이지 종합 보장분석 리포트 전용 모달 (및 A4 PDF 인쇄 뷰) */}
      {isReportModalOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 flex items-start justify-center print:static print:bg-white print:p-0 print:block"
          role="dialog"
          aria-modal="true"
          aria-label="1페이지 종합 보장분석 리포트"
        >
          <div className="w-full max-w-6xl my-auto print:max-w-none print:w-full">
            <OnePageReport
              customerId={customerId}
              policies={policies}
              analysisRows={analysisRows}
              onCloseModal={() => setIsReportModalOpen(false)}
            />
          </div>
        </div>
      )}

      {!isReportModalOpen && (
        <div className="hidden print:block print:w-full">
          <OnePageReport customerId={customerId} policies={policies} analysisRows={analysisRows} printOnly />
        </div>
      )}

      {/* 3-Stage 증권 파싱 & 스태틱 DB 데이터 갈이 모달 */}
      <PolicyRegisterModal
        isOpen={isParseModalOpen}
        onClose={() => setIsParseModalOpen(false)}
        customerId={customerId}
        masterDB={masterDB}
        onRegisterNormalizedPolicy={handleRegisterNormalizedPolicy}
      />

      {/* 신규 가입제안 / 보유보험 수동 직접 등록 모달 */}
      <ManualPolicyModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        customerId={customerId}
        masterDB={masterDB}
        analysisRows={analysisRows}
        defaultStatus={PolicyStatus.RECOMMENDED}
        onRegisterManualPolicy={handleRegisterManualPolicy}
      />

      {/* 10대 그룹 / 113개 스태틱 표준 보장 마스터 DB 관리 모달 */}
      <StandardRuleModal
        isOpen={isMasterDBModalOpen}
        onClose={() => setIsMasterDBModalOpen(false)}
        masterDB={masterDB}
        onSaveMasterDB={handleSaveMasterDB}
        onResetDefaultMasterDB={handleResetDefaultMasterDB}
      />
    </div>
  );
};
