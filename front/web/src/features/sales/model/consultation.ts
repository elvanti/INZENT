import { formatTime12, type ConsultState } from '@inzent/shared';

export const STATE_TONE: Record<ConsultState, 'neutral' | 'info' | 'warning' | 'success'> = {
  upcoming: 'info',
  overdue: 'warning',
  done: 'success',
  canceled: 'neutral',
};

/** 'YYYY-MM-DDTHH:mm' → '12.10 오후 2:30' */
export const consultWhen = (at: string) => `${at.slice(5, 10).replace('-', '.')} ${formatTime12(at.slice(11))}`;
