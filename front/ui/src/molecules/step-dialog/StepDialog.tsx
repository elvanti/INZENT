import type { ReactNode } from 'react';
import { Button } from '../../shadcn/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../shadcn/dialog';

/** 다단계 대화상자. 현재 단계 내용만 렌더하고 이전/다음/완료 버튼을 제공한다. 단계 상태는 호출자가 가진다. */
export function StepDialog({
  open,
  onOpenChange,
  title,
  description,
  steps,
  step,
  onStepChange,
  onComplete,
  nextDisabled,
  completeLabel = '완료',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  steps: { label: string; content: ReactNode }[];
  step: number;
  onStepChange: (step: number) => void;
  onComplete: () => void;
  nextDisabled?: boolean;
  completeLabel?: string;
}) {
  const last = step >= steps.length - 1;
  const cur = steps[step];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? `${step + 1}/${steps.length} 단계: ${cur?.label ?? ''}`}
          </DialogDescription>
        </DialogHeader>
        {cur?.content}
        <DialogFooter>
          {step > 0 ? (
            <Button type="button" variant="outline" onClick={() => onStepChange(step - 1)}>
              이전
            </Button>
          ) : null}
          {last ? (
            <Button type="button" disabled={nextDisabled} onClick={onComplete}>
              {completeLabel}
            </Button>
          ) : (
            <Button type="button" disabled={nextDisabled} onClick={() => onStepChange(step + 1)}>
              다음
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
