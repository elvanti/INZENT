import { UserCheck, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { BANK_OPTIONS } from '../../data/codes';
import type { SavedCustomer } from '../../data/customers';
import { isPhoneFormat, isRrnFormat, maskRrn } from '../../lib/rrn';

interface CustomerPickerProps {
  customers: readonly SavedCustomer[];
  selected: SavedCustomer;
  isMinor: boolean;
  onSelect: (customer: SavedCustomer) => void;
  onAdd: (customer: SavedCustomer) => void;
}

const FIELD = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs';

function QuickAddForm({ onAdd }: { onAdd: (customer: SavedCustomer) => void }) {
  const [name, setName] = useState('');
  const [rrn, setRrn] = useState('');
  const [phone, setPhone] = useState('');
  const [bankCode, setBankCode] = useState(BANK_OPTIONS[0]?.value ?? '');
  const [accountNumber, setAccountNumber] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    if (!isRrnFormat(rrn)) return setError('주민등록번호는 13자리로 입력해 주세요 (예: 900101-1234567).');
    if (!isPhoneFormat(phone)) return setError('전화번호 형식이 올바르지 않습니다 (예: 010-0000-0000).');
    if (!accountNumber.trim()) return setError('보험금을 받을 계좌번호를 입력해 주세요.');
    onAdd({
      id: `cust_${Date.now()}`,
      name: name.trim(),
      rrn: rrn.trim(),
      phone: phone.trim(),
      registeredAccount: { bankCode, accountNumber: accountNumber.trim(), holderName: name.trim() },
      preferredInsurerIds: [],
    });
  };

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="이름"
          aria-label="이름"
          className={FIELD}
        />
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={rrn}
          onChange={(e) => setRrn(e.target.value)}
          placeholder="주민등록번호 (900101-1234567)"
          aria-label="주민등록번호"
          className={`${FIELD} font-mono`}
        />
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="전화번호 (010-0000-0000)"
          aria-label="전화번호"
          className={`${FIELD} font-mono`}
        />
        <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} aria-label="은행" className={FIELD}>
          {BANK_OPTIONS.map((bank) => (
            <option key={bank.value} value={bank.value}>
              {bank.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          autoComplete="off"
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
          placeholder="기본 계좌번호"
          aria-label="기본 계좌번호"
          className={`${FIELD} font-mono`}
        />
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
        >
          고객 저장 후 선택
        </button>
      </div>
      {error && <p className="mt-2 text-[11px] font-medium text-rose-600">{error}</p>}
      <p className="mt-2 text-[11px] text-slate-500">
        입력한 고객 정보는 이 화면에만 머물고 새로고침하면 사라집니다(저장하지 않음).
      </p>
    </form>
  );
}

export function CustomerPicker({ customers, selected, isMinor, onSelect, onAdd }: CustomerPickerProps) {
  const [adding, setAdding] = useState(false);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-extrabold text-slate-900">저장된 고객 선택 (기본 인적사항 자동입력)</h2>
        </div>
        <button
          type="button"
          onClick={() => setAdding((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <UserPlus className="h-3.5 w-3.5" />
          {adding ? '닫기' : '신규 고객 등록'}
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {customers.map((customer) => {
          const active = customer.id === selected.id;
          return (
            <button
              key={customer.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(customer)}
              className={`rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                active
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="font-bold">{customer.name}</span>
              <span className={`ml-2 font-mono text-[11px] ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                {customer.phone}
              </span>
            </button>
          );
        })}
      </div>

      {adding && (
        <QuickAddForm
          onAdd={(customer) => {
            onAdd(customer);
            setAdding(false);
          }}
        />
      )}

      <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:grid-cols-3">
        <div>
          <span className="text-slate-500">성명:</span> <strong className="text-slate-900">{selected.name}</strong>
          {isMinor && (
            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
              미성년
            </span>
          )}
        </div>
        <div>
          <span className="text-slate-500">주민등록번호:</span>{' '}
          <strong className="font-mono text-slate-900">{maskRrn(selected.rrn)}</strong>
        </div>
        <div>
          <span className="text-slate-500">전화번호:</span>{' '}
          <strong className="font-mono text-slate-900">{selected.phone}</strong>
        </div>
      </div>
    </section>
  );
}
