// 템플릿 JSON 을 고쳐 보고 엔진이 어떻게 해석하는지 바로 확인하는 화면.
import { CheckCircle2, Code2, Lock, Play, PlusCircle, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { templatePath, type RegisterResult, type TemplateEntry } from '../../data/templates';
import { sensitiveFingerprint } from '../../lib/fingerprint';
import type { ClaimDraft } from '../wizard/useClaimDraft';
import sampleNewLine from './sample-new-line.json';

interface TemplateStudioTabProps {
  templates: readonly TemplateEntry[];
  /** 검증을 통과하면 목록에 넣고 청구 작성 화면의 종목으로 고른다. */
  onRegister: (raw: unknown) => RegisterResult;
  draft: ClaimDraft;
}

interface Feedback {
  ok: boolean;
  messages: string[];
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** 민감 값이 바뀌면 달라지는 지문(SHA-256 앞 16자리). 화면 확인용이며 저장하거나 검증에 쓰지 않는다. */
function useFingerprint(sensitive: Record<string, unknown>): string {
  const [fingerprint, setFingerprint] = useState('');
  const key = JSON.stringify(sensitive);
  useEffect(() => {
    let stale = false;
    sensitiveFingerprint(JSON.parse(key) as Record<string, unknown>)
      .then((hex) => {
        if (!stale) setFingerprint(hex.slice(0, 16));
      })
      .catch(() => {
        if (!stale) setFingerprint('');
      });
    return () => {
      stale = true;
    };
  }, [key]);
  return fingerprint;
}

export function TemplateStudioTab({ templates, onRegister, draft }: TemplateStudioTabProps) {
  const [selectedId, setSelectedId] = useState(draft.entry.id);
  const selected = templates.find((e) => e.id === selectedId) ?? draft.entry;
  const [editorText, setEditorText] = useState(() => pretty(selected.template));
  const [editorPath, setEditorPath] = useState(() => templatePath(selected.id));
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const model = draft.previewModel(selected);
  const fingerprint = useFingerprint(model.sensitive);

  const open = (entry: TemplateEntry) => {
    setSelectedId(entry.id);
    setEditorText(pretty(entry.template));
    setEditorPath(templatePath(entry.id));
    setFeedback(null);
  };

  const apply = (text: string, source: string) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      setFeedback({ ok: false, messages: [`JSON 문법 오류: ${e instanceof Error ? e.message : String(e)}`] });
      return;
    }
    const result = onRegister(json);
    if (!result.ok) {
      setFeedback({ ok: false, messages: result.issues });
      return;
    }
    setSelectedId(result.id);
    setEditorPath(templatePath(result.id));
    setFeedback({
      ok: true,
      messages: [`${source} 검증 통과 → ${templatePath(result.id)} 로 등록했습니다. 청구 작성 화면에 바로 반영됩니다.`],
    });
  };

  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setEditorText(text);
      apply(text, `파일 '${file.name}'`);
    };
    reader.onerror = () => setFeedback({ ok: false, messages: ['파일을 읽지 못했습니다.'] });
    reader.readAsText(file);
  };

  const loadSample = () => {
    setEditorText(pretty(sampleNewLine));
    setEditorPath(templatePath(`${sampleNewLine.line}/v${sampleNewLine.version}`));
    setFeedback({
      ok: true,
      messages: ["새 업권 예시를 불러왔습니다. '검증하고 반영'을 누르면 청구 작성 화면에 종목으로 추가됩니다."],
    });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
              F08 / TASK-060 청구 템플릿 엔진
            </span>
            <h2 className="mt-2 text-lg font-bold text-slate-900">템플릿 JSON 편집기 · 엔진 해석 결과</h2>
            <p className="mt-1 text-sm text-slate-600">
              새 종목이나 보험사별 양식은 코드를 고치지 않고 <code>templates/&lt;line&gt;/v&lt;N&gt;.json</code> 한 장만
              추가하면 됩니다. 입력란 표시·필수 검증·민감 정보 분리·서명 대상은 엔진이 템플릿에서 계산합니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadSample}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <PlusCircle className="h-4 w-4" />새 업권 JSON 예시 불러오기
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
              <Upload className="h-4 w-4" />
              템플릿 JSON 파일 업로드
              <input type="file" accept=".json" onChange={upload} className="hidden" />
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {templates.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={entry.id === selected.id}
              onClick={() => open(entry)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                entry.id === selected.id
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {entry.id}.json
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-900 p-5 text-slate-100 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs text-indigo-300">
              <Code2 className="h-4 w-4" />
              {editorPath}
            </div>
            <button
              type="button"
              onClick={() => apply(editorText, '편집한 내용')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-400"
            >
              <Play className="h-3.5 w-3.5" />
              검증하고 반영
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={`mb-3 rounded-lg border p-3 text-xs ${
                feedback.ok
                  ? 'border-emerald-700 bg-emerald-950/90 text-emerald-200'
                  : 'border-rose-700 bg-rose-950/90 text-rose-200'
              }`}
            >
              <ul className="space-y-1">
                {feedback.messages.map((message) => (
                  <li key={message} className="flex items-start gap-1.5">
                    {feedback.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    )}
                    <span>{message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <textarea
            value={editorText}
            onChange={(e) => setEditorText(e.target.value)}
            spellCheck={false}
            aria-label="템플릿 JSON"
            className="h-[460px] w-full resize-none rounded-xl border border-slate-700 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200 focus:border-indigo-400 focus:outline-none"
          />
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">저장 분리 미리보기 — {selected.id}</h3>
              <span
                title="민감 값의 SHA-256 앞 16자리. 값이 바뀌면 달라집니다(화면 확인용)."
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800"
              >
                <Lock className="h-3 w-3" />
                {fingerprint || '…'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              청구 작성 화면에 입력한 값 중 검증을 통과한 것만 보입니다. 숨겨진 항목의 값은 빠지고,{' '}
              <code>sensitive: true</code> 항목은 암호화 대상(<code>values_enc</code>)으로 나뉩니다.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-bold text-slate-700">claim.values (평문)</div>
                <pre className="mt-1.5 max-h-40 overflow-auto font-mono text-[11px] text-slate-700">
                  {pretty(model.plain)}
                </pre>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                <div className="text-[11px] font-bold text-amber-800">claim.values_enc (민감 · 암호화 대상)</div>
                <pre className="mt-1.5 max-h-40 overflow-auto font-mono text-[11px] text-amber-950">
                  {pretty(model.sensitive)}
                </pre>
              </div>
            </div>
            {model.issues.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-[11px] text-rose-600">
                {model.issues.map((issue) => (
                  <li key={`${issue.key}:${issue.code}`}>
                    • {issue.message} <span className="font-mono text-rose-400">({issue.code})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900">당사자 · 서명 대상</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {model.parties.map((party) => (
                <div
                  key={party.role}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    party.required
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-900'
                      : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <div className="font-bold">
                    {party.label} ({party.role})
                  </div>
                  <div className="mt-0.5 text-[11px]">
                    필수: {party.required ? '예' : '아니오'} | 서명 대상: {party.signature ? '예' : '아니오'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900">
              등록된 템플릿 ({templates.length}종 · 모두 엔진 검증 통과)
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              목록에는 <code>parseTemplate</code> 을 통과한 템플릿만 들어갑니다. 엔진 자동 테스트는 저장소 루트의{' '}
              <code>pnpm test</code>, 이 프로토타입의 테스트는 <code>npm test</code> 로 돌립니다.
            </p>
            <div className="mt-3 max-h-56 space-y-1.5 overflow-auto pr-1">
              {templates.map((entry) => {
                const { template } = entry;
                const required = template.fields.filter((f) => f.required || f.required_when).length;
                return (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-800">{templatePath(entry.id)}</span>
                      <div className="text-[11px] text-slate-500">
                        {template.title} · 입력 항목 {template.fields.length}개(필수·조건부 필수 {required}개) · 당사자{' '}
                        {template.parties.length}명 · 첨부 최대 {template.attachments.maxPages}장
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {entry.builtin ? template.status : `${template.status} · 편집본`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
