import { useState } from 'react';
import { Code2, Shield } from 'lucide-react';
import { CoverageAnalysisModule } from './components/CoverageAnalysisModule';

const DEMO_CUSTOMER_IDS = [
  { id: 'cust_temp_01', label: 'cust_temp_01 (종합 3건)' },
  { id: 'cust_temp_02', label: 'cust_temp_02 (단일 1건)' },
  { id: 'cust_new_03', label: 'cust_new_03 (빈 고객)' },
];

export function App() {
  const [customerId, setCustomerId] = useState('cust_temp_01');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 print:bg-white">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-slate-900 leading-tight">
                증권 파싱 &amp; 1페이지 보장분석 (프로토타입)
              </h1>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                샘플 데이터만 씁니다. 저장은 이 브라우저(localStorage)에만 됩니다.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2">
            <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
              <Code2 className="w-3.5 h-3.5 text-slate-400" />
              customerId
            </span>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              aria-label="테스트 고객 전환"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-blue-500 outline-none"
            >
              {DEMO_CUSTOMER_IDS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 print:p-0 print:max-w-none">
        {/* key: 고객이 바뀌면 모듈 상태를 새로 시작한다(이전 고객 데이터가 새 고객 저장소에 섞이지 않게). */}
        <CoverageAnalysisModule key={customerId} customerId={customerId} />
      </main>
    </div>
  );
}
