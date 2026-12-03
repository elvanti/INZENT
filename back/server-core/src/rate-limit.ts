// 메모리 고정 창 속도 제한(단일 인스턴스 기준). 인스턴스가 늘면 공유 저장소 어댑터로 바꾼다.
export interface RateRule {
  /** 창 안 최대 횟수 */
  max: number;
  windowSec: number;
}

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  /** 한도를 넘으면 남은 초, 아니면 null(그리고 1회 센다) */
  take(key: string, rule: RateRule): number | null {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + rule.windowSec * 1000 });
      this.sweep(t);
      return null;
    }
    if (cur.count >= rule.max) return Math.ceil((cur.resetAt - t) / 1000);
    cur.count += 1;
    return null;
  }

  private sweep(t: number) {
    if (this.hits.size < 10_000) return;
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }
}
