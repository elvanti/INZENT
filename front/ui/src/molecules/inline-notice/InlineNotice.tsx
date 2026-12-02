import type { ReactNode } from 'react';
import { AlertCircleIcon, AlertTriangleIcon, CheckCircle2Icon, InfoIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '../../shadcn/alert';
import { cn } from '../../shadcn/utils';

export type InlineNoticeTone = 'info' | 'success' | 'warning' | 'danger';

const TONE: Record<InlineNoticeTone, { cls: string; Icon: typeof InfoIcon }> = {
  info: { cls: 'bg-info-subtle text-info-subtle-foreground', Icon: InfoIcon },
  success: { cls: 'bg-success-subtle text-success-subtle-foreground', Icon: CheckCircle2Icon },
  warning: { cls: 'bg-warning-subtle text-warning-subtle-foreground', Icon: AlertTriangleIcon },
  danger: { cls: 'bg-danger-subtle text-danger-subtle-foreground', Icon: AlertCircleIcon },
};

/** shadcn Alert 래퍼. 아이콘+텍스트로 상태를 전달한다. 오류성은 role="alert", 그 외 기본 "note". */
export function InlineNotice({
  tone = 'info',
  title,
  role,
  className,
  children,
}: {
  tone?: InlineNoticeTone;
  title?: ReactNode;
  role?: 'note' | 'status' | 'alert';
  className?: string;
  children?: ReactNode;
}) {
  const { cls, Icon } = TONE[tone];
  return (
    <Alert
      role={role ?? (tone === 'danger' ? 'alert' : 'note')}
      data-tone={tone}
      className={cn('border-transparent', cls, className)}
    >
      <Icon aria-hidden="true" />
      {title ? <AlertTitle>{title}</AlertTitle> : null}
      {children ? <AlertDescription className="text-current">{children}</AlertDescription> : null}
    </Alert>
  );
}
