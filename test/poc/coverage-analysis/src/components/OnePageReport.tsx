import React, { useState, useMemo } from 'react';
import {
  Printer,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  TrendingUp,
  Wallet,
  Layers,
  X,
  ListFilter,
} from 'lucide-react';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Tooltip } from 'recharts';
import {
  COVERAGE_GROUPS,
  DiagnosisStatus,
  PolicyStatus,
  RenewalType,
  formatExactWon,
  formatKoreanWon,
  toLocalDateString,
} from '@bozone/shared';
import type { CoverageAnalysisRow, InsurancePolicy } from '@bozone/shared';
interface OnePageReportProps {
  customerId: string;
  policies: InsurancePolicy[];
  analysisRows: CoverageAnalysisRow[];
  onCloseModal?: () => void;
  /** 화면에 안 보이는 인쇄 전용 사본이면 true. 크기를 잴 수 없으니 차트를 고정 크기로 그린다. */
  printOnly?: boolean;
}

interface RadarTooltipPayloadItem {
  payload: {
    groupShortName: string;
    currentRate: number;
    withRecRate: number;
  };
}

interface CustomRadarTooltipProps {
  active?: boolean;
  payload?: RadarTooltipPayloadItem[];
}

const CustomRadarTooltip: React.FC<CustomRadarTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const data = payload[0]?.payload;
  if (!data) return null;
  return (
    <div className="rounded-xl bg-slate-900/95 text-white px-3 py-2 shadow-lg text-xs space-y-1 border border-slate-700">
      <div className="font-bold text-blue-300">{data.groupShortName}</div>
      <div>현재(유지) 달성률: {data.currentRate}%</div>
      <div className="text-indigo-300">권유 포함 달성률: {data.withRecRate}%</div>
    </div>
  );
};

const SHORT_GROUP_LABELS: Record<string, string> = {
  '사망 및 후유장해': '사망/장해',
  '암 보장': '암 보장',
  '뇌·심장 2대 질환 보장': '뇌·심장 2대',
  '만성질환·치매·기타 진단비': '만성/치매',
  '질병·상해·종수술 및 특정 수술비': '수술비',
  '골절·화상·척추관절 및 상해 치료': '골절/상해',
  '입원일당·간병인·간호간병·응급실': '입원/간병',
  '배상책임·법률·운전자/기타 비용': '배상/운전자',
  실손의료비: '실손의료비',
  '치아 보장': '치아 보장',
};

export const OnePageReport: React.FC<OnePageReportProps> = ({
  customerId,
  policies,
  analysisRows,
  onCloseModal,
  printOnly = false,
}) => {
  // 'compact' 모드는 스크롤 없이 한 장(One-Page)에 10대 그룹의 핵심 항목 + 실제 가입/제안된 모든 항목을 출력
  const [viewScope, setViewScope] = useState<'compact' | 'all113'>('compact');

  const activePolicies = policies.filter((p) => p.status === PolicyStatus.ACTIVE);
  const recommendedPolicies = policies.filter((p) => p.status === PolicyStatus.RECOMMENDED);
  const terminatedPolicies = policies.filter((p) => p.status === PolicyStatus.TERMINATED);

  const monthlyActiveTotal = activePolicies.reduce((sum, p) => sum + p.monthlyPremium, 0);
  const monthlyRecommendedDelta = recommendedPolicies.reduce((sum, p) => sum + p.monthlyPremium, 0);
  const monthlyWithRecommendedTotal = monthlyActiveTotal + monthlyRecommendedDelta;

  const totalPaidActive = activePolicies.reduce((sum, p) => sum + p.paidAmount, 0);
  const totalRemainingActive = activePolicies.reduce((sum, p) => sum + p.remainingAmount, 0);
  const totalRemainingWithRec =
    totalRemainingActive + recommendedPolicies.reduce((sum, p) => sum + p.remainingAmount, 0);

  // 10대 그룹별 데이터 묶기
  const tenGroupSections = useMemo(() => {
    return COVERAGE_GROUPS.map((groupName, index) => {
      const groupAllRows = analysisRows.filter((r) => r.categoryGroup === groupName);
      const filteredRows =
        viewScope === 'all113'
          ? groupAllRows
          : groupAllRows.filter((r) => r.isKeyReportItem || r.currentAmount > 0 || r.withRecommendedAmount > 0);

      // 만약 compact 필터 결과가 비어있는 그룹이라면 대표 상위 2개를 노출하여 10대 그룹 모두 한눈에 보이게 함
      const displayRows = filteredRows.length > 0 ? filteredRows : groupAllRows.slice(0, 2);

      // 그룹 평균 달성률 계산 (레이더 차트용)
      const targetBasis = displayRows.length > 0 ? displayRows : groupAllRows;
      const avgCurrentRate =
        targetBasis.length > 0
          ? Math.round(targetBasis.reduce((acc, r) => acc + Math.min(100, r.achievementRate), 0) / targetBasis.length)
          : 0;
      const avgWithRecRate =
        targetBasis.length > 0
          ? Math.round(
              targetBasis.reduce((acc, r) => acc + Math.min(100, r.withRecommendedRate), 0) / targetBasis.length,
            )
          : 0;

      return {
        groupIndex: index + 1,
        groupName,
        shortLabel: SHORT_GROUP_LABELS[groupName] || groupName,
        totalCount: groupAllRows.length,
        rows: displayRows,
        avgCurrentRate,
        avgWithRecRate,
      };
    });
  }, [analysisRows, viewScope]);

  const displayedTotalRows = useMemo(() => tenGroupSections.flatMap((g) => g.rows), [tenGroupSections]);

  const sufficientCount = displayedTotalRows.filter((r) => r.diagnosis === DiagnosisStatus.SUFFICIENT).length;
  const insufficientCount = displayedTotalRows.filter((r) => r.diagnosis === DiagnosisStatus.INSUFFICIENT).length;
  const unsubscribedCount = displayedTotalRows.filter((r) => r.diagnosis === DiagnosisStatus.UNSUBSCRIBED).length;

  const radarData = tenGroupSections.map((sec) => ({
    groupShortName: sec.shortLabel,
    currentRate: sec.avgCurrentRate,
    withRecRate: sec.avgWithRecRate,
  }));

  const reportDate = toLocalDateString(new Date());

  const renderDiagnosisBadge = (status: DiagnosisStatus) => {
    if (status === DiagnosisStatus.SUFFICIENT) {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/25">
          <ShieldCheck className="w-2.5 h-2.5" />
          충분
        </span>
      );
    }
    if (status === DiagnosisStatus.INSUFFICIENT) {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/25">
          <AlertTriangle className="w-2.5 h-2.5" />
          부족
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/25">
        <ShieldAlert className="w-2.5 h-2.5" />
        미가입
      </span>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4 print:border-none print:shadow-none print:p-0 print:rounded-none print:space-y-3">
      {/* 리포트 최상단 헤더 & PDF 출력 컨트롤 */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-extrabold tracking-wider uppercase">
              ONE-PAGE MASTER REPORT
            </span>
            <span className="text-xs text-slate-400 font-medium">
              기준일: {reportDate} · 고객ID: {customerId} · 스태틱 마스터 DB 10대 그룹 분석
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5">1페이지 종합 보장분석 진단 리포트</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {/* 한장 컴팩트 뷰 vs 113개 전체 표준보장 뷰 전환 */}
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setViewScope('compact')}
              className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 transition-all ${
                viewScope === 'compact' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5 text-blue-600" />
              1페이지 핵심·가입 요약 ({displayedTotalRows.length})
            </button>
            <button
              type="button"
              onClick={() => setViewScope('all113')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all ${
                viewScope === 'all113' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              113개 전체 표준보장 보기
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Printer className="w-4 h-4" />
            PDF 저장 / A4 인쇄
          </button>

          {onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
              aria-label="리포트 닫기"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 1. 상단 요약 카드 (보유현황 / 월 총 납입금 / 기납입 및 잔여납입 / 진단 요약) */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>보유 및 제안 계약</span>
            <Layers className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-3">
            <div>
              <span className="text-[10px] text-slate-500 block">유지 보험</span>
              <span className="text-lg font-extrabold text-blue-700">{activePolicies.length}건</span>
            </div>
            <div className="h-5 w-px bg-slate-200" />
            <div>
              <span className="text-[10px] text-slate-500 block">권유(제안)</span>
              <span className="text-lg font-extrabold text-indigo-600">{recommendedPolicies.length}건</span>
            </div>
            {terminatedPolicies.length > 0 && (
              <>
                <div className="h-5 w-px bg-slate-200" />
                <div>
                  <span className="text-[10px] text-slate-400 block">해지제외</span>
                  <span className="text-xs font-bold text-slate-400">{terminatedPolicies.length}건</span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="sm:col-span-5 rounded-xl bg-blue-600 text-white p-3 shadow-2xs flex flex-col justify-between print:bg-slate-100 print:text-slate-900 print:border print:border-slate-300">
          <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100 print:text-slate-600">
            <span>월 총 납입금 (유지 상태 합산)</span>
            <Wallet className="w-3.5 h-3.5 text-blue-200 print:text-slate-500" />
          </div>
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-xl font-extrabold tracking-tight">
              {formatExactWon(monthlyActiveTotal)}
              <span className="text-[11px] font-normal text-blue-100 ml-1 print:text-slate-500">/ 월</span>
            </div>
            <div className="rounded-lg bg-blue-700/70 px-2 py-0.5 text-[11px] print:bg-white print:border print:border-slate-200">
              <span className="text-blue-200 print:text-slate-500">권유 포함: </span>
              <strong className="font-bold text-white print:text-indigo-700">
                {formatExactWon(monthlyWithRecommendedTotal)}
              </strong>
              {monthlyRecommendedDelta > 0 && (
                <span className="ml-1 text-amber-200 font-semibold print:text-indigo-600">
                  (+{formatExactWon(monthlyRecommendedDelta)})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="sm:col-span-4 rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>기납입 및 향후 납입 총액 (유지 기준)</span>
            <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] text-slate-400 block">전체 기납입 합계</span>
              <span className="text-xs sm:text-sm font-extrabold text-slate-800">
                {formatKoreanWon(totalPaidActive)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">향후 납입할 총액</span>
              <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                {formatKoreanWon(totalRemainingActive)}
              </span>
              {recommendedPolicies.length > 0 && (
                <span className="block text-[10px] text-indigo-600 font-semibold">
                  권유포함 {formatKoreanWon(totalRemainingWithRec)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. 중단 핵심: 10대 그룹 멀티 컬럼 그리드 (One-Page 레이아웃) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
            스태틱 마스터 DB 10대 그룹 보장 진단표 (통합암 등 동일증권 중복특약 MAX 자동보정 적용)
          </h3>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">충분 {sufficientCount}</span>
            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-bold">부족 {insufficientCount}</span>
            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold">미가입 {unsubscribedCount}</span>
          </div>
        </div>

        {/* 10대 그룹 2열 멀티 컬럼 컴팩트 그리드 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-3 items-start">
          {tenGroupSections.map((section) => (
            <div
              key={section.groupName}
              className="rounded-xl border border-slate-200 overflow-hidden bg-white break-inside-avoid"
            >
              <div className="px-3 py-1.5 bg-slate-900 text-white flex items-center justify-between text-[11px]">
                <span className="font-extrabold">
                  [그룹 {section.groupIndex}] {section.groupName}
                </span>
                <span className="text-slate-300 text-[10px] font-semibold">
                  달성률 {section.avgCurrentRate}%
                  {recommendedPolicies.length > 0 && ` → 권유시 ${section.avgWithRecRate}%`}
                </span>
              </div>

              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold text-[10px]">
                    <th className="py-1.5 px-2.5">스태틱 DB 표준 보장명</th>
                    <th className="py-1.5 px-2 text-right">권장금액</th>
                    <th className="py-1.5 px-2 text-right">현재합산</th>
                    <th className="py-1.5 px-2 text-right">부족금액</th>
                    <th className="py-1.5 px-2 text-center">상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {section.rows.map((row) => {
                    const recAdded = row.withRecommendedAmount - row.currentAmount;
                    return (
                      <tr key={row.standardCode} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center gap-1">
                            <span className="font-bold text-slate-900 leading-tight">{row.standardName}</span>
                            {row.calcMethod === 'MAX_PER_POLICY' && (
                              <span
                                className="px-1 py-0.2 rounded bg-purple-100 text-purple-800 text-[9px] font-extrabold shrink-0"
                                title="동일 증권 내 최댓값 1개만 인정"
                              >
                                MAX
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-medium text-slate-500 whitespace-nowrap">
                          {formatKoreanWon(row.recommendedAmount)}
                        </td>
                        <td className="py-1.5 px-2 text-right whitespace-nowrap">
                          <span className="font-extrabold text-slate-900">{formatKoreanWon(row.currentAmount)}</span>
                          {recAdded > 0 && (
                            <span className="block text-[9px] font-bold text-indigo-600">
                              권유시 {formatKoreanWon(row.withRecommendedAmount)}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-right whitespace-nowrap">
                          {row.shortageAmount <= 0 ? (
                            <span className="font-bold text-emerald-600">충분</span>
                          ) : (
                            <span className="font-extrabold text-rose-600">-{formatKoreanWon(row.shortageAmount)}</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          {renderDiagnosisBadge(row.diagnosis)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      {/* 3. 하단: 10대 그룹 밸런스 레이더 차트 & 가입/제안 보험 요약표 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 print:grid-cols-12 gap-3 pt-1 break-inside-avoid">
        <div className="lg:col-span-5 print:col-span-5 rounded-xl border border-slate-200 p-3 bg-slate-50/40 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold text-slate-900">10대 그룹 보장 밸런스 차트</h4>
            <div className="flex items-center gap-2 text-[10px] font-bold">
              <span className="inline-flex items-center gap-1 text-blue-600">
                <span className="w-2 h-2 rounded-full bg-blue-600" />
                현재 유지
              </span>
              {recommendedPolicies.length > 0 && (
                <span className="inline-flex items-center gap-1 text-indigo-500">
                  <span className="w-2 h-2 rounded-full bg-indigo-400" />
                  권유 포함
                </span>
              )}
            </div>
          </div>

          <div className="h-48 w-full min-w-0">
            {printOnly ? (
              <RadarChart width={360} height={192} cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                <PolarGrid stroke="#cbd5e1" />
                <PolarAngleAxis dataKey="groupShortName" tick={{ fill: '#334155', fontSize: 10, fontWeight: 700 }} />
                <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
                {recommendedPolicies.length > 0 && (
                  <Radar
                    name="권유 포함"
                    dataKey="withRecRate"
                    stroke="#6366f1"
                    fill="#818cf8"
                    fillOpacity={0.25}
                    strokeDasharray="3 3"
                  />
                )}
                <Radar name="현재 유지" dataKey="currentRate" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.45} />
                <Tooltip content={<CustomRadarTooltip />} />
              </RadarChart>
            ) : (
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 192 }}>
                <RadarChart cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                  <PolarGrid stroke="#cbd5e1" />
                  <PolarAngleAxis dataKey="groupShortName" tick={{ fill: '#334155', fontSize: 10, fontWeight: 700 }} />
                  <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
                  {recommendedPolicies.length > 0 && (
                    <Radar
                      name="권유 포함"
                      dataKey="withRecRate"
                      stroke="#6366f1"
                      fill="#818cf8"
                      fillOpacity={0.25}
                      strokeDasharray="3 3"
                    />
                  )}
                  <Radar name="현재 유지" dataKey="currentRate" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.45} />
                  <Tooltip content={<CustomRadarTooltip />} />
                </RadarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 print:col-span-7 rounded-xl border border-slate-200 p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-extrabold text-slate-900">
                보유 및 제안 보험 계약 요약표 ({policies.length}건)
              </h4>
              <span className="text-[10px] text-slate-400">
                해지 계약 및 미분류(UNCLASSIFIED) 특약은 합산에서 제외됨
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] text-slate-500 font-bold">
                    <th className="py-1.5 pr-2">보험 상품명</th>
                    <th className="py-1.5 px-2 text-center">갱신</th>
                    <th className="py-1.5 px-2">가입 ~ 만기일</th>
                    <th className="py-1.5 px-2 text-right">월보험료</th>
                    <th className="py-1.5 pl-2 text-center">상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {policies.map((pol) => {
                    const isTerm = pol.status === PolicyStatus.TERMINATED;
                    const isRec = pol.status === PolicyStatus.RECOMMENDED;
                    const pRenewal = pol.renewalType || RenewalType.NON_RENEWAL;
                    return (
                      <tr key={pol.policyId} className={isTerm ? 'opacity-50' : ''}>
                        <td className="py-1.5 pr-2 font-bold text-slate-800 max-w-[180px] truncate">
                          {pol.productName}
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              pRenewal === RenewalType.RENEWAL
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {pRenewal}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-[10px] text-slate-500 whitespace-nowrap">
                          {pol.startDate} ~ {pol.endDate} ({pol.paymentYears || 20}년납)
                        </td>
                        <td className="py-1.5 px-2 text-right font-extrabold text-slate-900 whitespace-nowrap">
                          {formatExactWon(pol.monthlyPremium)}
                        </td>
                        <td className="py-1.5 pl-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold ${
                              isTerm
                                ? 'bg-slate-100 text-slate-500'
                                : isRec
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {pol.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {policies.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        등록된 보험 계약이 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
            <span>
              ※ 본 리포트는 스태틱 표준 보장 마스터 DB(10대 그룹 / 113개 항목) 기준 데이터 갈이 합산 분석 자료입니다.
            </span>
            <span className="font-bold text-slate-500">Bozone 보장분석 엔진(프로토타입)</span>
          </div>
        </div>
      </div>
    </div>
  );
};
