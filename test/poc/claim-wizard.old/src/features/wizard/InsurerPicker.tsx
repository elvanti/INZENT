import { Building2, Check, ChevronDown, ChevronUp, ExternalLink, Search, X } from 'lucide-react';
import { useState } from 'react';
import { DENTAL_FORMS_FOLDER_URL } from '../../config';
import { lineLabel } from '../../data/codes';
import {
  INSURER_CATEGORIES,
  INSURER_CATEGORY_LABELS,
  isFaxNumber,
  type Insurer,
  type InsurerCategory,
} from '../../data/insurers';
import type { TemplateEntry } from '../../data/templates';
import { INELIGIBILITY_LABELS, type Ineligibility } from '../../domain/claim';

interface InsurerPickerProps {
  insurers: readonly Insurer[];
  templates: readonly TemplateEntry[];
  activeTemplateId: string;
  selectedIds: readonly string[];
  selected: readonly Insurer[];
  dental: boolean;
  blocked: (insurer: Insurer) => Ineligibility | null;
  onToggle: (insurer: Insurer) => void;
  onSelectTemplate: (id: string) => void;
}

type CategoryTab = 'all' | InsurerCategory;

export function InsurerPicker(props: InsurerPickerProps) {
  const { insurers, templates, selected, dental, blocked } = props;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<CategoryTab>('all');

  const eligible = insurers.filter((i) => !blocked(i));
  const tabs: [CategoryTab, string][] = [
    ['all', `전체 (${eligible.length})`],
    ...INSURER_CATEGORIES.map((c): [CategoryTab, string] => [
      c,
      `${INSURER_CATEGORY_LABELS[c]} (${eligible.filter((i) => i.category === c).length})`,
    ]),
  ];
  const query = search.trim().toLowerCase();
  const visible = insurers.filter(
    (i) =>
      (tab === 'all' || i.category === tab) &&
      (!query || i.name.toLowerCase().includes(query) || (i.faxNumber ?? '').includes(query)),
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-slate-50/80"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Building2 className="h-4 w-4 text-indigo-600" />
          <span className="text-sm font-extrabold text-slate-900">
            청구할 보험사 선택 ({dental ? '치아보험 ' : ''}청구 가능 {eligible.length}개사)
          </span>
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
            {selected.length}곳 선택됨
          </span>
          {selected.length > 0 && (
            <span className="text-xs font-medium text-slate-500">({selected.map((i) => i.name).join(', ')})</span>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-700">
          {open ? '접기' : '눌러서 보험사 선택'}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <div className="border-t border-slate-200 bg-slate-50/60 p-5">
          {dental && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-900">
              <span>
                <strong>치아보험 모드:</strong> 치과치료확인서 양식이 없는 보험사는 치아보험 미취급으로 보고 선택에서
                제외합니다.
              </span>
              <a
                href={DENTAL_FORMS_FOLDER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-indigo-700 underline"
              >
                치과치료확인서 양식 폴더 열기
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    tab === key
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="보험사 빠른 검색 (예: 라이나, 삼성)"
                aria-label="보험사 검색"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs focus:border-indigo-600 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
            <span className="mr-1 text-[11px] font-bold text-slate-500">청구 종목:</span>
            {templates.map((entry) => {
              const active = entry.id === props.activeTemplateId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => props.onSelectTemplate(entry.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {lineLabel(entry.template.line, entry.template.title)}
                </button>
              );
            })}
          </div>

          <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {visible.map((insurer) => {
              const reason = blocked(insurer);
              const isSelected = !reason && props.selectedIds.includes(insurer.id);
              const direct = insurer.dispatchMode === 'direct_fax' && isFaxNumber(insurer.faxNumber);
              return (
                <button
                  key={insurer.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  disabled={reason !== null}
                  onClick={() => props.onToggle(insurer)}
                  className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition ${
                    reason
                      ? 'cursor-not-allowed border-slate-200 bg-slate-100/70 opacity-50'
                      : isSelected
                        ? 'border-indigo-600 bg-indigo-50/90 ring-1 ring-indigo-600'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {INSURER_CATEGORY_LABELS[insurer.category]}
                      </span>
                      <span className="text-xs font-bold text-slate-900">{insurer.name}</span>
                      {dental && insurer.hasDentalInsurance && (
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          치과확인서
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {reason
                        ? INELIGIBILITY_LABELS[reason]
                        : direct
                          ? `팩스 바로전송 (${insurer.faxNumber})`
                          : '개별번호 확인 · 파일/PDF'}
                    </div>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      isSelected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
            {visible.length === 0 && <p className="text-xs text-slate-500">조건에 맞는 보험사가 없습니다.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
