import type { ReactNode } from 'react';
import { Button, Panel, PhoneIcon, RadioGroup, UsersIcon } from '@yuzu/ui';
import type { ClaimDetail } from '../model/types';
import { nextStepOf } from '../model/progress';
import styles from './ClaimDetail.module.css';

const MODES = {
  in_person: { label: '대면 서명', description: '고객이 이 기기 화면에 서명해요', icon: <UsersIcon /> },
  untact: { label: '비대면 서명', description: '고객에게 서명 링크를 보내요', icon: <PhoneIcon /> },
} as const;

/**
 * 다음 단계(시안 08 청구 상세-03 '다음 단계 · 서명 받기'): 작성 중이면 오늘 약속 안내 · 서명 방식(대면/비대면) · [서명 화면 열기].
 * 서명 화면은 보험사를 저장해야 연다. 작성 중이 아니면 다음에 올 일과 고른 서명 방식을 보인다.
 */
export function NextStepCard({
  claim: c,
  needsSignature,
  meeting,
  modeLocked,
  modeBusy,
  onMode,
  onOpenSigning,
  revertHint = false,
}: {
  claim: ClaimDetail;
  needsSignature: boolean;
  /** 오늘 이 고객과의 약속 안내(앱이 상담 feature 에서 넣는다) */
  meeting?: ReactNode;
  /** 서명 방식을 바꿀 수 없는 이유(받은 서명이 있음 등). 있으면 고르기를 막고 이유를 보인다 */
  modeLocked: string | null;
  modeBusy: boolean;
  onMode: (mode: 'in_person' | 'untact') => void;
  onOpenSigning: () => void;
  /** 서명 대기·서명 완료: 보험사·당사자·내용은 작성 중으로 되돌린 뒤에만 바꾼다(DB가 막는다) */
  revertHint?: boolean;
}) {
  if (c.status === 'draft' && needsSignature) {
    const ready = c.targets.length > 0;
    return (
      <Panel variant="dashboard" className={styles.next} title="다음 단계 · 서명 받기">
        {meeting}
        <RadioGroup
          legend="서명 방식"
          hideLegend
          variant="card"
          className={styles.modes}
          value={c.signMode}
          disabled={!!modeLocked || modeBusy}
          onValueChange={(v) => v !== c.signMode && onMode(v as 'in_person' | 'untact')}
          options={(['in_person', 'untact'] as const).map((value) => ({ value, ...MODES[value] }))}
        />
        <div className={styles.nextAction}>
          <Button className={styles.nextButton} disabled={!ready} onClick={onOpenSigning}>
            서명 화면 열기
          </Button>
          {!ready ? (
            <p className={styles.nextHint}>보험사를 저장하면 누를 수 있어요</p>
          ) : modeLocked ? (
            <p className={styles.nextHint}>{modeLocked}</p>
          ) : null}
        </div>
      </Panel>
    );
  }
  const step = nextStepOf(c.status);
  const mode = MODES[c.signMode];
  return (
    <Panel variant="dashboard" className={styles.next} title={step.title}>
      <p className={styles.nextText}>{step.text}</p>
      {revertHint ? (
        <p className={styles.nextText}>
          보험사·청구 당사자·내용을 바꾸려면 더 보기에서 ‘작성 중으로 되돌리기’를 먼저 눌러 주세요.
        </p>
      ) : null}
      {needsSignature ? (
        <div className={styles.modeNow}>
          <span className={styles.modeNowIcon} aria-hidden="true">
            {mode.icon}
          </span>
          <p>
            <strong>{mode.label}</strong>
            {mode.description}
          </p>
        </div>
      ) : null}
    </Panel>
  );
}
