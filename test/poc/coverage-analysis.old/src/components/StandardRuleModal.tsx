import React, { useState, useMemo, useEffect } from 'react';
import { Database, X, Plus, Search, RefreshCw, RotateCcw, Tag, Ban } from 'lucide-react';
import { COVERAGE_GROUPS, formatKoreanWon } from '@bozone/shared';
import type { CalcMethod, CoverageMasterItem } from '@bozone/shared';
interface StandardRuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  masterDB: CoverageMasterItem[];
  onSaveMasterDB: (updatedDB: CoverageMasterItem[], reRunDataSwapOnAll: boolean) => void;
  onResetDefaultMasterDB: () => void;
}

export const StandardRuleModal: React.FC<StandardRuleModalProps> = ({
  isOpen,
  onClose,
  masterDB,
  onSaveMasterDB,
  onResetDefaultMasterDB,
}) => {
  const [draftDB, setDraftDB] = useState<CoverageMasterItem[]>(masterDB);
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [incKeywordInputs, setIncKeywordInputs] = useState<Record<string, string>>({});
  const [excKeywordInputs, setExcKeywordInputs] = useState<Record<string, string>>({});

  // 신규 스태틱 항목 추가 상태
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newCode, setNewCode] = useState<string>('');
  const [newGroup, setNewGroup] = useState<string>(COVERAGE_GROUPS[1] ?? '');
  const [newName, setNewName] = useState<string>('');
  const [newRecManWon, setNewRecManWon] = useState<number>(1000);
  const [newCalcMethod, setNewCalcMethod] = useState<CalcMethod>('SUM');
  const [newPriority, setNewPriority] = useState<number>(15);
  const [newIncKw, setNewIncKw] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setDraftDB(masterDB);
      setIncKeywordInputs({});
      setExcKeywordInputs({});
    }
  }, [isOpen, masterDB]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return draftDB.filter((item) => {
      if (selectedGroup !== 'ALL' && item.categoryGroup !== selectedGroup) {
        return false;
      }
      if (!q) return true;
      return (
        item.standardCode.toLowerCase().includes(q) ||
        item.standardName.toLowerCase().includes(q) ||
        item.includeKeywords.some((k) => k.toLowerCase().includes(q)) ||
        item.excludeKeywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [draftDB, selectedGroup, searchQuery]);

  if (!isOpen) return null;

  const handleUpdateItem = (standardCode: string, updates: Partial<CoverageMasterItem>) => {
    setDraftDB((prev) => prev.map((item) => (item.standardCode === standardCode ? { ...item, ...updates } : item)));
  };

  const handleAddIncludeKeyword = (code: string) => {
    const kw = (incKeywordInputs[code] || '').trim();
    if (!kw) return;
    setDraftDB((prev) =>
      prev.map((item) => {
        if (item.standardCode !== code) return item;
        if (item.includeKeywords.includes(kw)) return item;
        return { ...item, includeKeywords: [...item.includeKeywords, kw] };
      }),
    );
    setIncKeywordInputs((prev) => ({ ...prev, [code]: '' }));
  };

  const handleAddExcludeKeyword = (code: string) => {
    const kw = (excKeywordInputs[code] || '').trim();
    if (!kw) return;
    setDraftDB((prev) =>
      prev.map((item) => {
        if (item.standardCode !== code) return item;
        if (item.excludeKeywords.includes(kw)) return item;
        return { ...item, excludeKeywords: [...item.excludeKeywords, kw] };
      }),
    );
    setExcKeywordInputs((prev) => ({ ...prev, [code]: '' }));
  };

  const handleCreateCustomMasterItem = () => {
    const cleanName = newName.trim();
    if (!cleanName) return;
    const generatedCode = newCode.trim().toUpperCase() || `USR_${String(draftDB.length + 1).padStart(2, '0')}`;

    if (draftDB.some((d) => d.standardCode === generatedCode)) {
      return;
    }

    const keywords = newIncKw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const created: CoverageMasterItem = {
      standardCode: generatedCode,
      categoryGroup: newGroup,
      standardName: cleanName,
      recommendedAmount: Math.max(0, Math.round(newRecManWon * 10000)),
      calcMethod: newCalcMethod,
      priority: Math.max(1, Math.round(newPriority || 15)),
      includeKeywords: keywords.length > 0 ? keywords : [cleanName.replace(/\s+/g, '')],
      excludeKeywords: [],
      isKeyReportItem: true,
    };

    setDraftDB((prev) => [created, ...prev]);
    setNewCode('');
    setNewName('');
    setNewIncKw('');
    setShowAddForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="static-db-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[93vh] flex flex-col overflow-hidden">
        {/* 모달 헤더 */}
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 id="static-db-modal-title" className="text-base font-extrabold text-slate-900">
                스태틱(Static) 표준 보장 마스터 DB 관리 ({draftDB.length}개 등록)
              </h2>
              <p className="text-xs text-slate-500">
                10대 그룹별 매칭 우선순위(Priority), 포함/제외 키워드, 권장 보장금액 및 중복방지 합산방식(SUM /
                MAX_PER_POLICY)을 설정합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm((p) => !p)}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              신규 표준코드 추가
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 상단 검색 & 10대 그룹 필터 바 */}
        <div className="px-6 py-3 bg-white border-b border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="표준코드(CAN_03), 표준 보장명, 매칭 키워드 검색..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-500 outline-none"
              />
            </div>
            <span className="text-xs font-semibold text-slate-500">
              조회된 항목: <strong className="text-slate-900">{filteredItems.length}</strong>개
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedGroup('ALL')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                selectedGroup === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              전체 10대 그룹 ({draftDB.length})
            </button>
            {COVERAGE_GROUPS.map((grp, idx) => {
              const count = draftDB.filter((d) => d.categoryGroup === grp).length;
              return (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setSelectedGroup(grp)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    selectedGroup === grp ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  G{idx + 1}. {grp} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* 본문 리스트 */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3 bg-slate-50/50">
          {showAddForm && (
            <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4 space-y-3">
              <div className="text-xs font-extrabold text-blue-900">+ 새 스태틱 표준 보장 마스터 항목 등록</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">표준코드</label>
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="예: USR_01"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">10대 그룹 선택</label>
                  <select
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                  >
                    {COVERAGE_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">표준 보장명</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="예: 중증치매 진단비"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">권장금액(만원)</label>
                  <input
                    type="number"
                    value={newRecManWon}
                    onChange={(e) => setNewRecManWon(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-blue-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">합산방식 / 우선순위</label>
                  <div className="flex gap-1">
                    <select
                      value={newCalcMethod}
                      onChange={(e) => setNewCalcMethod(e.target.value as CalcMethod)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-[11px] font-bold"
                    >
                      <option value="SUM">SUM</option>
                      <option value="MAX_PER_POLICY">MAX</option>
                    </select>
                    <input
                      type="number"
                      value={newPriority}
                      onChange={(e) => setNewPriority(Number(e.target.value) || 15)}
                      className="w-12 rounded-lg border border-slate-300 bg-white px-1.5 py-1.5 text-center font-bold"
                      title="우선순위 (낮을수록 먼저 매칭)"
                    />
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newIncKw}
                  onChange={(e) => setNewIncKw(e.target.value)}
                  placeholder="포함 키워드 (쉼표로 구분, 예: 중증치매진단, 치매진단비)"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleCreateCustomMasterItem}
                  disabled={!newName.trim()}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-extrabold"
                >
                  마스터 추가
                </button>
              </div>
            </div>
          )}

          {filteredItems.map((item) => {
            const manWon = Number((item.recommendedAmount / 10000).toFixed(1));
            return (
              <div
                key={item.standardCode}
                className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center text-xs">
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <span className="px-2 py-1 rounded-md bg-slate-900 text-white font-mono text-[11px] font-extrabold">
                      {item.standardCode}
                    </span>
                    <span
                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold"
                      title="매칭 우선순위 (숫자가 작을수록 먼저 매칭)"
                    >
                      P:{item.priority}
                    </span>
                  </div>

                  <div className="sm:col-span-3">
                    <span className="text-[10px] font-semibold text-slate-400 block">{item.categoryGroup}</span>
                    <input
                      type="text"
                      value={item.standardName}
                      onChange={(e) =>
                        handleUpdateItem(item.standardCode, {
                          standardName: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-2 py-1 font-extrabold text-slate-900 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="text-[10px] text-slate-400 block">
                      권장 보장금액 ({formatKoreanWon(item.recommendedAmount)})
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min={0}
                        step={10}
                        value={manWon}
                        onChange={(e) => {
                          const val = Math.max(0, parseFloat(e.target.value) || 0);
                          handleUpdateItem(item.standardCode, {
                            recommendedAmount: Math.round(val * 10000),
                          });
                        }}
                        className="w-full rounded-lg border border-slate-200 pl-2 pr-8 py-1 text-right font-extrabold text-blue-700"
                      />
                      <span className="absolute right-2 text-[10px] text-slate-400">만원</span>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-slate-400 block">합산 방식 (calcMethod)</label>
                    <select
                      value={item.calcMethod}
                      onChange={(e) =>
                        handleUpdateItem(item.standardCode, {
                          calcMethod: e.target.value as CalcMethod,
                        })
                      }
                      className={`w-full rounded-lg border px-2 py-1 text-[11px] font-bold outline-none ${
                        item.calcMethod === 'MAX_PER_POLICY'
                          ? 'border-purple-300 bg-purple-50 text-purple-800'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <option value="SUM">SUM (단순 합산)</option>
                      <option value="MAX_PER_POLICY">MAX_PER_POLICY (증권내 최대)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-slate-400 block">우선순위(낮을수록 우선)</label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={item.priority}
                      onChange={(e) =>
                        handleUpdateItem(item.standardCode, {
                          priority: Math.max(1, Number(e.target.value) || 15),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-2 py-1 text-center font-bold text-slate-700"
                    />
                  </div>
                </div>

                {/* 포함 키워드 / 제외 키워드 편집 바 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-bold text-blue-700 inline-flex items-center gap-0.5 mr-1">
                      <Tag className="w-3 h-3" />
                      포함:
                    </span>
                    {item.requiredAllKeywords &&
                      item.requiredAllKeywords.map((rk) => (
                        <span
                          key={`req_${rk}`}
                          className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold"
                          title="필수 AND 조건 키워드"
                        >
                          +{rk}
                        </span>
                      ))}
                    {item.includeKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-medium"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateItem(item.standardCode, {
                              includeKeywords: item.includeKeywords.filter((k) => k !== kw),
                            })
                          }
                          className="text-blue-400 hover:text-rose-600"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      value={incKeywordInputs[item.standardCode] || ''}
                      onChange={(e) =>
                        setIncKeywordInputs((p) => ({
                          ...p,
                          [item.standardCode]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddIncludeKeyword(item.standardCode);
                        }
                      }}
                      placeholder="+포함키워드 Enter"
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] w-28 outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-bold text-rose-600 inline-flex items-center gap-0.5 mr-1">
                      <Ban className="w-3 h-3" />
                      제외:
                    </span>
                    {item.excludeKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-medium"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateItem(item.standardCode, {
                              excludeKeywords: item.excludeKeywords.filter((k) => k !== kw),
                            })
                          }
                          className="text-rose-400 hover:text-rose-800"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      value={excKeywordInputs[item.standardCode] || ''}
                      onChange={(e) =>
                        setExcKeywordInputs((p) => ({
                          ...p,
                          [item.standardCode]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddExcludeKeyword(item.standardCode);
                        }
                      }}
                      placeholder="+제외키워드 Enter"
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] w-28 outline-none focus:border-rose-500"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* 푸터 */}
        <div className="px-6 py-4 border-t border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onResetDefaultMasterDB();
              onClose();
            }}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            113개 초기 스태틱 마스터 DB로 복원
          </button>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveMasterDB(draftDB, false);
                onClose();
              }}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 transition-colors"
            >
              마스터 기준만 저장
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveMasterDB(draftDB, true);
                onClose();
              }}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              저장 및 보유 특약 전체 재매칭(데이터 갈이)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
