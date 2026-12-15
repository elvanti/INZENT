import { useState } from 'react';
import { Button, PencilIcon, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';

/** 증권 카드의 월 보험료 입력·수정(2026-12-11 사용자 요청). 연필 아이콘 하나로, 보험료가 없으면 입력·있으면 수정 */
export function PremiumEditor({
  productName,
  premiumKrw,
  busy,
  onSave,
}: {
  productName: string;
  premiumKrw: number | null;
  busy: boolean;
  /** 저장에 성공하면 true */
  onSave: (premium: number | null) => Promise<boolean>;
}) {
  const [value, setValue] = useState<string | null>(null);
  // 0원도 입력한 값이다(서버가 받는다). 없는 것은 null 만
  const missing = premiumKrw == null;
  if (value === null)
    return (
      <Button
        variant="ghost"
        icon={<PencilIcon />}
        aria-label={`${productName} ${missing ? '보험료 입력' : '보험료 수정'}`}
        title={missing ? '보험료 입력' : '보험료 수정'}
        disabled={busy}
        onClick={() => setValue(missing ? '' : premiumKrw.toLocaleString('ko-KR'))}
      />
    );
  const digits = value.replace(/\D/g, '');
  return (
    <span className={page.pager}>
      <TextField
        label={`${productName} 월 보험료(원)`}
        inputMode="numeric"
        maxLength={15}
        value={value}
        // 치는 대로 천 단위 쉼표를 넣는다
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
          setValue(d ? Number(d).toLocaleString('ko-KR') : '');
        }}
      />
      <Button variant="secondary" onClick={() => setValue(null)}>
        취소
      </Button>
      <Button
        loading={busy}
        disabled={digits === '' && missing}
        onClick={() => void onSave(digits ? Number(digits) : null).then((ok) => ok && setValue(null))}
      >
        저장
      </Button>
    </span>
  );
}
