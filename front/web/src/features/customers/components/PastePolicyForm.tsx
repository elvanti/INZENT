import { useState } from 'react';
import { formatKoreanWon } from '@inzent/shared';
import { Button, Notice, Textarea } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { readPastedPolicy, type PastedPolicy } from '../model/pastePolicy';

/**
 * [가입내역] 증권 글 붙여 넣기(2026-12-11 사용자 요청): 보장분석과 같은 파서로 읽고, 확인한 뒤 [카드로 저장]하면
 * 가입 중인 보험 카드가 생긴다. 붙여 넣은 글은 이 화면 메모리에만 두고 서버로 보내지 않는다.
 */
export function PastePolicyForm({
  busy,
  onSave,
  onCancel,
}: {
  busy: boolean;
  onSave: (p: PastedPolicy) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const [read, setRead] = useState<PastedPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const analyze = () => {
    try {
      setRead(readPastedPolicy(text));
      setError(null);
    } catch (e) {
      setRead(null);
      setError(e instanceof Error ? e.message : '증권 글을 읽지 못했습니다.');
    }
  };
  return (
    <div className={page.stack}>
      {read ? (
        <section aria-label="읽은 증권" className={page.stack}>
          <p>
            {read.insurerName ? <span className={page.muted}>{read.insurerName} </span> : null}
            <strong>{read.productName}</strong>
          </p>
          <p className={page.muted}>
            {[
              read.premium === null ? '보험료 모름' : `월 ${read.premium.toLocaleString('ko-KR')}원`,
              read.contractDate,
              read.endTermText ? `만기 ${read.endTermText}` : null,
              read.paymentTermText ? `${read.paymentTermText}납` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {read.riders.length ? (
            <ul className={page.bullets} aria-label="읽은 특약">
              {read.riders.map((r, i) => (
                <li key={i}>
                  {r.name} · {r.category ?? '미분류'} ·{' '}
                  {r.amountKrw === null ? '금액 모름' : formatKoreanWon(r.amountKrw)}
                </li>
              ))}
            </ul>
          ) : (
            <p className={page.muted}>특약을 찾지 못했습니다.</p>
          )}
          {read.warnings.length ? (
            <Notice tone="warning">
              <ul className={page.bullets}>
                {read.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setRead(null)}>
              다시 붙여 넣기
            </Button>
            <Button
              loading={busy}
              onClick={() =>
                void onSave(read).then((ok) => {
                  if (ok) setText('');
                })
              }
            >
              카드로 저장
            </Button>
          </div>
        </section>
      ) : (
        <>
          <Textarea
            label="증권 텍스트"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="보험 증권을 복사해 붙여 넣으세요."
          />
          <p className={page.hint}>붙여 넣은 글은 저장하지 않습니다. 읽은 상품·보험료·특약만 카드로 저장합니다.</p>
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={onCancel}>
              취소
            </Button>
            <Button onClick={analyze} disabled={!text.trim()}>
              분석
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
