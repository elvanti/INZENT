// 오류(RTK Query·authApi·흐름 Error) → 기기 화면 안내. errors.ts의 코드별 문구를 덮어쓴다.
import { ApiError, apiErrorOf } from '../../../platform/api';
import { errorOf } from '../../../platform/api/errors';
import { enrollErrorView, type EnrollErrorView } from './errors';

export function describeError(e: unknown): EnrollErrorView & { code: string } {
  const v = e instanceof ApiError ? apiErrorOf(e) : errorOf(e);
  return { code: v.code, ...enrollErrorView(v.code, v.message) };
}
