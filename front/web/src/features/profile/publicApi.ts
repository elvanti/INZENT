// 공개 명함 API(로그인 없음, unclaimed/publicApi.ts 와 같은 모양). 로그인 클라이언트(토큰 갱신)를 거치지 않는다
import { ApiError } from '../../platform/api/client';
import type { PlannerCard } from './api';

export async function fetchPlannerCard(slug: string): Promise<PlannerCard> {
  const res = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? ''}/v1/public/cards/${encodeURIComponent(slug)}`, {
    credentials: 'omit',
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) throw new ApiError(res.status, json);
  return json as PlannerCard;
}
