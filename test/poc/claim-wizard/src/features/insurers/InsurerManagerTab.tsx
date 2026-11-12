import {
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  FolderUp,
  PhoneCall,
  Plus,
  Search,
  Send,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { DENTAL_FORMS_FOLDER_URL } from '../../config';
import { INSURER_LINE_CHOICES, lineLabel } from '../../data/codes';
import {
  INSURER_CATEGORIES,
  INSURER_CATEGORY_LABELS,
  isFaxNumber,
  normalizeInsurer,
  type DispatchMode,
  type Insurer,
  type InsurerCategory,
} from '../../data/insurers';
import { isImageDataUrl } from '../../lib/dataUrl';
import { downloadTextFile } from '../../lib/download';
import { matchDentalForms } from './dentalFormMatch';
import { insurersToCsv, mergeInsurers, parseInsurerCsv, parseInsurerJson } from './insurerIo';

interface InsurerManagerTabProps {
  insurers: Insurer[];
  onChange: (next: Insurer[]) => void;
}

type Filter = 'all' | 'dental' | InsurerCategory;

const readText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('파일을 읽지 못했습니다.'));
    reader.readAsText(file);
  });

/** 이미지 파일이면 data URL 로 읽는다(인쇄 묶음에 원본 양식을 붙이는 용도). 그 밖의 파일은 이름만 쓴다. */
const readImage = (file: File) =>
  new Promise<string | undefined>((resolve) => {
    if (!file.type.startsWith('image/')) return resolve(undefined);
    const reader = new FileReader();
    reader.onload = () => resolve(isImageDataUrl(reader.result) ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });

function AddInsurerForm({ onAdd }: { onAdd: (insurer: Insurer) => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<InsurerCategory>('non_life');
  const [mode, setMode] = useState<DispatchMode>('direct_fax');
  const [fax, setFax] = useState('');
  const [phone, setPhone] = useState('');
  const [formCode, setFormCode] = useState('');
  const [dental, setDental] = useState(true);
  const [lines, setLines] = useState<string[]>(['non_life']);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('보험사명을 입력해 주세요.');
    if (mode === 'direct_fax' && !isFaxNumber(fax)) {
      return setError(
        '팩스 바로 발송은 청구 팩스번호가 필요합니다 (예: 0505-000-0000). 번호를 모르면 "청구서 파일 제공"을 고르세요.',
      );
    }
    if (lines.length === 0 && !dental) return setError('취급 종목을 하나 이상 고르세요.');
    onAdd(
      normalizeInsurer({
        id: `custom_${Date.now()}`,
        name: name.trim(),
        category,
        supportedLines: lines.length > 0 ? lines : ['dental'],
        dispatchMode: mode,
        faxNumber: mode === 'direct_fax' ? fax.trim() : undefined,
        callCenterPhone: phone.trim(),
        formCode: formCode.trim(),
        faxLimitNote: mode === 'direct_fax' ? '팩스 즉시 발송 가능' : '개별 팩스번호 확인 필요 → 청구서 파일 제공',
        hasDentalInsurance: dental,
      }),
    );
    setName('');
    setFax('');
    setError(null);
  };

  const field = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs';
  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
        <Plus className="h-4 w-4 text-indigo-600" />새 보험사·공제 직접 추가
      </h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
        <label className="block text-xs font-semibold text-slate-700">
          분류
          <select value={category} onChange={(e) => setCategory(e.target.value as InsurerCategory)} className={field}>
            {INSURER_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {INSURER_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700 md:col-span-2">
          보험사명
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 군인공제회 / 경찰공제회"
            className={field}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          처리 방식
          <select value={mode} onChange={(e) => setMode(e.target.value as DispatchMode)} className={field}>
            <option value="direct_fax">팩스 바로 발송</option>
            <option value="file_only">청구서 파일 제공</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          청구 팩스번호
          <input
            type="tel"
            value={fax}
            disabled={mode === 'file_only'}
            onChange={(e) => setFax(e.target.value)}
            placeholder={mode === 'direct_fax' ? '0505-000-0000' : '개별 확인'}
            className={`${field} font-mono disabled:bg-slate-100`}
          />
        </label>
        <div className="text-xs font-semibold text-slate-700">
          콜센터 / 양식코드
          <div className="mt-1 flex gap-1">
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="1588-0000"
              aria-label="콜센터 번호"
              className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs font-normal"
            />
            <input
              type="text"
              value={formCode}
              onChange={(e) => setFormCode(e.target.value)}
              placeholder="양식코드"
              aria-label="양식코드"
              className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs font-normal"
            />
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
            <input
              type="checkbox"
              checked={dental}
              onChange={(e) => setDental(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            치아보험 취급 (치과치료확인서 양식 있음)
          </label>
          {INSURER_LINE_CHOICES.map((line) => {
            const checked = lines.includes(line);
            return (
              <label key={line} className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => setLines((prev) => (checked ? prev.filter((x) => x !== line) : [...prev, line]))}
                  className="rounded border-slate-300 text-indigo-600"
                />
                {lineLabel(line, line)}
              </label>
            );
          })}
        </div>
        <button
          type="submit"
          className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          목록에 추가
        </button>
      </div>
      {error && <p className="mt-2 text-[11px] font-medium text-rose-600">{error}</p>}
    </form>
  );
}

export function InsurerManagerTab({ insurers, onChange }: InsurerManagerTabProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [feedback, setFeedback] = useState<string[]>([]);

  const dentalCount = insurers.filter((i) => i.hasDentalInsurance).length;
  const filters: [Filter, string][] = [
    ['all', `전체 (${insurers.length})`],
    ['dental', `치아보험 가능 (${dentalCount})`],
    ...INSURER_CATEGORIES.map((c): [Filter, string] => [
      c,
      `${INSURER_CATEGORY_LABELS[c]} (${insurers.filter((i) => i.category === c).length})`,
    ]),
  ];
  const query = search.trim().toLowerCase();
  const visible = insurers.filter((i) => {
    if (filter === 'dental' ? !i.hasDentalInsurance : filter !== 'all' && i.category !== filter) return false;
    if (!query) return true;
    return [i.name, i.formCode, i.dentalFormFileName ?? '', i.faxNumber ?? '', i.callCenterPhone].some((s) =>
      s.toLowerCase().includes(query),
    );
  });

  const update = (id: string, change: (insurer: Insurer) => Insurer) =>
    onChange(insurers.map((i) => (i.id === id ? normalizeInsurer(change(i)) : i)));

  const toggleMode = (id: string) =>
    update(id, (i) => ({ ...i, dispatchMode: i.dispatchMode === 'direct_fax' ? 'file_only' : 'direct_fax' }));
  const toggleDental = (id: string) => update(id, (i) => ({ ...i, hasDentalInsurance: !i.hasDentalInsurance }));

  /**
   * 치과치료확인서 파일 묶음과 보험사를 짝짓는다. 양식 파일이 있는 보험사만 치아보험 취급으로 두고
   * 나머지는 "치아보험 없음"으로 바꾸므로, 폴더의 파일을 한꺼번에 올려야 한다.
   */
  const syncDentalForms = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const result = matchDentalForms(
      insurers,
      files.map((f) => f.name),
    );
    const images = new Map(await Promise.all(files.map(async (f) => [f.name, await readImage(f)] as const)));
    const turnedOff = insurers.filter((i) => i.hasDentalInsurance && !result.matched.has(i.id));

    onChange(
      insurers.map((i) => {
        const fileName = result.matched.get(i.id);
        if (!fileName) return normalizeInsurer({ ...i, hasDentalInsurance: false });
        return normalizeInsurer({
          ...i,
          hasDentalInsurance: true,
          dentalFormFileName: fileName,
          dentalFormDataUrl: images.get(fileName) ?? i.dentalFormDataUrl,
        });
      }),
    );
    setFeedback([
      `치과치료확인서 ${files.length}개 파일 확인: ${result.matched.size}개 보험사와 짝지었습니다.`,
      ...(turnedOff.length > 0
        ? [`양식이 없어 '치아보험 없음'으로 바꾼 보험사: ${turnedOff.map((i) => i.name).join(', ')}`]
        : []),
      ...result.ambiguous.map(
        (a) => `보험사를 하나로 정할 수 없어 건너뜀: ${a.file} (후보: ${a.candidates.join(', ')})`,
      ),
      ...(result.duplicates.length > 0 ? [`같은 보험사의 파일이 또 있어 건너뜀: ${result.duplicates.join(', ')}`] : []),
      ...(result.unmatched.length > 0 ? [`맞는 보험사를 찾지 못한 파일: ${result.unmatched.join(', ')}`] : []),
    ]);
  };

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await readText(file);
      const result = file.name.toLowerCase().endsWith('.json')
        ? parseInsurerJson(text)
        : parseInsurerCsv(text, `csv_${Date.now()}`);
      if (!result.ok) return setFeedback([`가져오기 실패: ${result.error}`]);
      if (result.insurers.length === 0) return setFeedback(['가져올 수 있는 보험사가 없습니다.', ...result.skipped]);
      const next = mergeInsurers(insurers, result.insurers, importMode);
      onChange(next);
      setFeedback([
        `${file.name} 에서 ${result.insurers.length}건을 읽어 총 ${next.length}개 보험사가 되었습니다.`,
        ...(result.skipped.length > 0
          ? [`형식이 맞지 않아 건너뛴 항목 ${result.skipped.length}건:`, ...result.skipped]
          : []),
      ]);
    } catch (err) {
      setFeedback([`가져오기 실패: ${err instanceof Error ? err.message : String(err)}`]);
    }
  };

  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          <strong>아래 팩스번호·양식코드·취급 종목은 확인되지 않은 샘플 데이터입니다.</strong> 실제 청구에 쓰기 전에 각
          보험사 공식 안내로 번호를 확인해야 합니다. 잘못된 번호로 보내면 고객의 진료 정보와 주민등록번호가 엉뚱한
          곳으로 갑니다.
        </span>
      </p>

      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              치과치료확인서 양식 폴더 ({dentalCount}개사 치아보험 취급 / {insurers.length - dentalCount}개사 미취급)
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              폴더의 양식 파일을 한꺼번에 올리면 파일 이름으로 보험사를 찾아 짝짓습니다. 양식이 없는 보험사는
              &lsquo;치아보험 없음&rsquo;으로 바뀝니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={DENTAL_FORMS_FOLDER_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              양식 폴더 열기
            </a>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700">
              <FolderUp className="h-3.5 w-3.5" />
              양식 파일 일괄 매칭 (없는 곳 자동 제외)
              <input
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.hwp"
                onChange={(e) => void syncDentalForms(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              보험사 팩스번호 · 치아보험 설정 ({insurers.length}개사)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              표에서 <strong>치아보험 취급 여부</strong>와 <strong>팩스 바로 발송 / 파일 제공</strong>을 눌러 바꿀 수
              있습니다. 바꾼 내용은 새로고침하면 사라지니 필요하면 JSON 으로 저장해 두세요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={importMode}
              onChange={(e) => setImportMode(e.target.value === 'replace' ? 'replace' : 'merge')}
              aria-label="가져오기 방식"
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="merge">업로드 시 기존 목록에 병합</option>
              <option value="replace">업로드 파일로 전체 교체</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800">
              <Upload className="h-4 w-4" />
              팩스목록 업로드 (.json/.csv)
              <input type="file" accept=".json,.csv" onChange={(e) => void importFile(e)} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'bozone-insurers.json',
                  JSON.stringify(insurers, null, 2),
                  'application/json;charset=utf-8',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              JSON 저장
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile('bozone-insurers.csv', insurersToCsv(insurers), 'text/csv;charset=utf-8')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileDown className="h-4 w-4" />
              CSV 저장
            </button>
          </div>
        </div>

        {feedback.length > 0 && (
          <ul
            role="status"
            className="mt-4 space-y-1 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900"
          >
            {feedback.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>

      <AddInsurerForm onAdd={(insurer) => onChange([insurer, ...insurers])} />

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap gap-1.5">
            {filters.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  filter === key ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="보험사명 / 팩스번호 검색..."
              aria-label="보험사 검색"
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">분류 / 보험사명</th>
                <th className="px-4 py-3">치아보험 (치과치료확인서)</th>
                <th className="px-4 py-3">발송 방식 (눌러서 전환)</th>
                <th className="px-4 py-3">청구 팩스번호 / 안내</th>
                <th className="px-4 py-3">고객센터</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((insurer) => (
                <tr key={insurer.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {INSURER_CATEGORY_LABELS[insurer.category]}
                      </span>
                      <Building2 className="h-4 w-4 text-slate-400" />
                      <span className="font-bold text-slate-900">{insurer.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={insurer.hasDentalInsurance}
                        onClick={() => toggleDental(insurer.id)}
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                          insurer.hasDentalInsurance
                            ? 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200'
                            : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                        }`}
                      >
                        {insurer.hasDentalInsurance && <CheckCircle2 className="h-3 w-3" />}
                        {insurer.hasDentalInsurance ? '치아보험 가능' : '치아보험 없음'}
                      </button>
                      {insurer.hasDentalInsurance && (
                        <a
                          href={insurer.dentalFormUrl ?? DENTAL_FORMS_FOLDER_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                        >
                          {insurer.dentalFormFileName ?? '치과치료확인서'}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleMode(insurer.id)}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold transition ${
                        insurer.dispatchMode === 'direct_fax'
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                      }`}
                    >
                      {insurer.dispatchMode === 'direct_fax' ? (
                        <Send className="h-3 w-3" />
                      ) : (
                        <FileDown className="h-3 w-3" />
                      )}
                      {insurer.dispatchMode === 'direct_fax' ? '팩스 바로 발송' : '작성 파일 제공'}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {insurer.dispatchMode === 'direct_fax' ? (
                      <div>
                        <input
                          type="tel"
                          value={insurer.faxNumber ?? ''}
                          onChange={(e) => update(insurer.id, (i) => ({ ...i, faxNumber: e.target.value }))}
                          placeholder="팩스번호 입력"
                          aria-label={`${insurer.name} 팩스번호`}
                          aria-invalid={!isFaxNumber(insurer.faxNumber)}
                          className="w-44 rounded border border-slate-300 px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none aria-[invalid=true]:border-rose-400"
                        />
                        {!isFaxNumber(insurer.faxNumber) && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600">
                            번호가 없거나 형식이 달라 바로 발송할 수 없습니다.
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-amber-800">{insurer.faxLimitNote}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <PhoneCall className="h-3.5 w-3.5 text-slate-400" />
                      {insurer.callCenterPhone || '-'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
