import { Building2, Cpu, Send, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { SAMPLE_INSURERS, type Insurer } from './data/insurers';
import { BUILTIN_TEMPLATES, registerTemplate, type RegisterResult, type TemplateEntry } from './data/templates';
import { SimulatedFaxPort } from './delivery/simulatedFax';
import { InsurerManagerTab } from './features/insurers/InsurerManagerTab';
import { TemplateStudioTab } from './features/studio/TemplateStudioTab';
import { ClaimWizard } from './features/wizard/ClaimWizard';
import { useClaimDraft } from './features/wizard/useClaimDraft';

type Tab = 'wizard' | 'insurers' | 'studio';

export function App() {
  const [tab, setTab] = useState<Tab>('wizard');
  const [templates, setTemplates] = useState<TemplateEntry[]>(BUILTIN_TEMPLATES);
  const [insurers, setInsurers] = useState<Insurer[]>(SAMPLE_INSURERS);
  const [faxPort] = useState(() => new SimulatedFaxPort());
  // 작성 중인 청구는 탭을 오가도 유지되도록 여기서 들고 있는다.
  const draft = useClaimDraft(templates, insurers);

  const register = (raw: unknown): RegisterResult => {
    const result = registerTemplate(templates, raw);
    if (result.ok) {
      setTemplates(result.list);
      draft.selectTemplate(result.id);
    }
    return result;
  };

  const tabs: [Tab, LucideIcon, string][] = [
    ['wizard', Send, '간편 청구 작성'],
    ['insurers', Building2, `보험사 팩스/치아양식 (${insurers.length})`],
    ['studio', Cpu, '템플릿 엔진 (TASK-060)'],
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white">
              BZ
            </div>
            <div>
              <h1 className="flex items-center gap-2 text-base font-extrabold tracking-tight text-slate-900">
                초간편 보험금 청구서 생성 & 팩스 전송
                <span className="shrink-0 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  프로토타입
                </span>
              </h1>
              <p className="text-[11px] text-slate-500">질병 · 상해 · 교통사고 · 치아보험(치과치료확인서) 통합 청구</p>
            </div>
          </div>

          <nav className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
            {tabs.map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => setTab(key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto mt-6 px-4 sm:px-6">
        {tab === 'wizard' && <ClaimWizard draft={draft} templates={templates} insurers={insurers} faxPort={faxPort} />}
        {tab === 'insurers' && (
          <div className="mx-auto max-w-6xl">
            <InsurerManagerTab insurers={insurers} onChange={setInsurers} />
          </div>
        )}
        {tab === 'studio' && (
          <div className="mx-auto max-w-6xl">
            <TemplateStudioTab templates={templates} onRegister={register} draft={draft} />
          </div>
        )}
      </main>
    </div>
  );
}
