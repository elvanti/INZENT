# 비대면 서명 링크 엔진 (F16) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 서명 링크 토큰·생성·열람·2차 확인·제출·회수·재발송 판정 엔진과 PoC.
**Architecture:** `packages/shared/src/signing-links/` — 행(`SigningLink`)을 받아 `{ ok, link | reason }`을 돌려주는 순수 함수. 토큰만 WebCrypto(`crypto.getRandomValues`, `crypto.subtle.digest`).
**Tech Stack:** TypeScript 6, vitest, vite PoC + CDP smoke.
**Spec:** `docs/superpowers/specs/2026-11-18-signing-links-engine-design.md`

## Global Constraints
- `now: string` 인자, 오프셋 없으면 KST. 읽을 수 없는 now → RangeError.
- 기본값 `SIGNING_LINK_DEFAULTS = { ttlHours: 72, maxAttempts: 5, maxSends: 5, resendCooldownSeconds: 60 }`.
- export 접두 `signingLink`/`SigningLink`/`SIGNING_LINK`. 토큰 원문은 반환값 `token` 외 어디에도 없음.
- 결과 형태: `{ ok: true; link: SigningLink } | { ok: false; reason: SigningLinkReason }`.

## Review Focus
1. `expiresAt === now` → expired(모든 동작 거부).
2. 잠긴·만료·회수·제출된 링크에 2차 확인 → 시도 수 불변, 거부.
3. 형식 틀린 생년월일 → 시도 수 불변, `malformed`.
4. 재발송 후 옛 토큰 해시는 행과 불일치(`matchesSigningToken` false).
5. 행 날짜 읽기 불가 → `invalid_row`로 거부, 통과 없음.

---

### Task 1: 타입·시각·토큰
**Files:** Create `signing-links/{types,time,token}.ts`; Test `packages/shared/test/signing-links.test.ts`
**Produces:**
- `SIGNING_LINK_STATUSES`(6), `SigningLinkStatus`, `SIGNING_LINK_STATUS_LABELS`, `SigningLinkSecondFactor = 'birth_date' | 'birth_date+phone_last4'`, `SigningLink`(schema 컬럼 camelCase, `tokenHash: string` hex, `roles: PartyRole[]`), `SIGNING_LINK_DEFAULTS`, `SigningLinkPolicy`, `SigningLinkReason`(코드 유니온), `SigningLinkResult`.
- `parseSigningTime(iso): number`(NaN 가능), `requireSigningNow(now): number`.
- `generateSigningToken(): Promise<{ token; tokenHash }>`, `hashSigningToken(token): Promise<string>`, `isWellFormedSigningToken(token): boolean`(`^[A-Za-z0-9_-]{43}$`), `matchesSigningToken(token, tokenHash): Promise<boolean>`(형식 불량 false, 상수 시간 비교).
- [ ] 테스트: 토큰 43자·형식·100개 유일, 해시 64 hex, `hashSigningToken('abc')` = `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`, matches true/false/형식 불량 false, 시각 해석(KST·Z 동일 순간, 2월 30일 NaN, now 불량 RangeError)
- [ ] RED → 구현 → GREEN → 커밋

### Task 2: 생성·실효 상태·열람·회수
**Files:** Create `signing-links/lifecycle.ts`
**Produces:**
- `planSigningLink(input: { id; claimId; roles: string[]; tokenHash; createdBy; now; recipientPhoneLast4?: string|null; secondFactor?; existing: SigningLink[]; policy?: Partial<SigningLinkPolicy> }): SigningLinkResult` — 사유 `no_roles | unknown_role | duplicate_role | open_link_exists | phone_required | bad_phone`. 결과 행: status pending, attempts 0, sentCount 1, lastSentAt=now, expiresAt=now+ttl(ISO Z).
- `effectiveSigningLinkStatus(link, now): SigningLinkStatus | 'invalid_row'`
- `openSigningLink(link, now): SigningLinkResult` — pending→opened(openedAt), opened 그대로; 그 외 사유 = 실효 상태(`expired|revoked|locked|submitted|invalid_row`).
- `revokeSigningLink(link, now)` — pending/opened만.
- [ ] 테스트: 정상 생성 필드, 사유 6종, 같은 청구 열린 링크 거부·만료된 건 허용·다른 청구 무관, 경계 만료, 열람 전이·재열람, 회수, 회수 후 열람 거부, 날짜 불량 행 → invalid_row
- [ ] RED → GREEN → 커밋

### Task 3: 2차 확인·제출·재발송·문구
**Files:** Create `signing-links/verify.ts`, `signing-links/index.ts`, `README.md`; Modify `packages/shared/src/index.ts`
**Produces:**
- `normalizeBirthDate(input): string | null`(YYMMDD 6자리로 반환, 8자리는 월일 범위 검사)
- `verifySigningSecondFactor(link, input: { birthDate; phoneLast4? }, expected: { birthDate; phoneLast4? }, now): { ok: true; link } | { ok: false; reason: 'mismatch'|'malformed'|SigningLinkReason; link; remaining: number }` — 실패 시 attempts+1, 도달 시 status locked.
- `submitSigningLink(link, now, { verified: boolean })` — opened만, verified 필수(`not_verified`), pending이면 `not_opened`.
- `planSigningLinkResend(link, now, newTokenHash, policy?)` — pending/opened·미만료, `send_limit`·`cooldown`; tokenHash 교체, expiresAt 재설정, sentCount+1.
- `SIGNING_LINK_REASON_MESSAGES: Record<SigningLinkReason|'mismatch'|'malformed', string>`
- [ ] 테스트: 성공, 불일치 남은 횟수, 5회째 잠김·잠긴 뒤 시도 불변, 형식 불량 불변, 6/8자리·구분자 동일, phone 모드 둘 다 필요, 제출 3사유+성공, 재발송 교체·옛 토큰 불일치·쿨다운·한도·종료 상태 거부, 문구에 숫자 없음(개인정보 미포함), 루트 export
- [ ] RED → GREEN, shared typecheck·eslint → 커밋

### Task 4: PoC `test/poc/signing-links`
설계사 패널(생성·재발송·회수·시계 +1시간/+3일·상태) + 고객 패널(링크 열기·생년월일·제출·안내 문구). smoke로 생성→열람→오입력 남은 횟수→정상→제출, 5회 잠김, 재발송 후 옛 링크 거부, 만료, 모바일 가로 스크롤 없음.

### Task 5: 전체 검증·리뷰·PR
