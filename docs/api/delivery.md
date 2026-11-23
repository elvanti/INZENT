# delivery — 청구서 전달 기록

> 원천: back/api/openapi.json (D-053 T2-2, FN-065, N19 부분 확정)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

보험사별 청구서(대상, `claim_target`)를 어떻게 전달했는지 기록한다. 채널 독립 구조(`claim_transmission` + 전달 채널 포트)이고, 지금 구현된 채널은 `self_manual` 하나다: 설계사가 내려받은 PDF를 직접 보내고(팩스·메일 등) 결과를 수기로 기록한다. 서버는 보내지 않으며 평문 PDF가 서버를 지나지 않는다. 벤더 API·대행자·이메일 채널은 계약·법률이 풀린 뒤 채널 값과 어댑터만 더한다.

흐름: 청구가 `document_ready`가 되면 `transitionClaim`(`to: sending`, claim.send + 최근 MFA)으로 전송을 시작한다 → 보험사 대상마다 `recordDeliveryOutcome`으로 결과(`delivered`·`failed`)를 기록한다 → 모든 대상이 끝나면 청구 상태가 DB에서 집계된다(성공만 `sent`, 실패만 `failed`, 섞이면 `partially_failed`, 전부 취소 `canceled`). 실패한 대상은 청구를 다시 `sending`으로 돌린 뒤 같은 API로 다시 기록한다(`attempt` +1).

- 기록 상태 전이(DB 표 `ref.delivery_status_transition`): `queued → sending | canceled`, `sending → delivered | failed`. 끝난 기록(`delivered`·`failed`·`canceled`)은 바꿀 수 없다. `self_manual`은 한 요청 안에서 `queued → sending → 결과`로 간다.
- 멱등: `requestNo`(클라이언트가 결과 기록마다 새로 만드는 8~64자 키, 조직 안에서 유일). 같은 키 + 같은 내용은 새로 만들지 않고 같은 결과를 `200 replayed: true`로 돌려준다(감사도 다시 남기지 않음). 같은 키에 다른 내용이거나 다른 대상이면 409 `request_no_conflict`. 같은 키의 동시 요청은 트랜잭션 첫머리의 advisory 잠금으로 줄 세워 뒤 요청이 앞 요청의 결과를 재생한다. 키는 `crypto.randomUUID()` 계열로 만든다(조직 안 유일이라 예측 가능한 키는 다른 구성원이 선점할 수 있다).
- 증빙 파일(선택): 이 청구 담당자의 살아 있는 `claim_attachment` 용도 파일만(`registerFile`로 먼저 올린다). 남의 파일·다른 조직 파일·다른 용도·삭제된 파일은 400 `bad_evidence_file`.
- 분실 선언 유예(`loss_pending`) 중에도 결과 기록은 된다(암호문을 새로 쓰지 않는다). 증빙 파일을 새로 올리는 `registerFile`은 기존 규칙대로 423 `keys_loss_pending`이다.
- 감사 `delivery_record`: meta는 `outcome`(`delivered`·`failed`)·`method`(`self_manual`) 코드값뿐이다. 보낸 곳·메모·파일 id는 남기지 않는다.
- 가시성·쓰기: 읽기는 청구와 같다(담당 planner, 배정 assistant, 조직 owner·admin은 남의 청구의 대상·문서·전달 기록·첨부도 열람). 쓰기는 담당 planner·배정 assistant만(DB 정책 `owner_writable`, owner·admin은 403). 다른 조직은 404.

| operationId | 메서드·경로 |
|---|---|
| `recordDeliveryOutcome` | `POST /v1/claim-targets/{targetId}/transmissions` |
| `getClaimDelivery` | `GET /v1/claims/{claimId}/delivery` |

### `recordDeliveryOutcome`

`POST /v1/claim-targets/{targetId}/transmissions` — 보험사 대상 하나의 수기 전달 결과를 기록한다. 대상 상태와(모든 대상이 끝나면) 청구 상태가 DB 트리거로 따라 움직인다.

- 인증: 액세스 토큰 + 조직 선택(tid). 권한 `claim.write`
- 전제: 청구가 `sending`, 대상이 `document_ready`(첫 시도) 또는 `failed`(재시도), 대상에 살아 있는 `fax_bundle` 문서가 있음

**요청 본문** (`application/json`, 필수: 예)

```text
{
  requestNo: string;              // 멱등 키, ^[A-Za-z0-9_-]{8,64}$
  channel?: "self_manual";        // 기본 self_manual
  outcome: "delivered" | "failed";
  receiverNumber?: string | null; // 보낸 곳(접수 팩스 등), 숫자·+-() 공백 5~40자
  note?: string | null;           // 수기 메모 최대 500자(감사·로그에 남지 않음)
  evidenceFileId?: string | null; // uuid, 증빙 파일(선택)
}
```

**응답**

- `201` 새로 기록, `200` 같은 `requestNo` 재요청(`replayed: true`) (`application/json`)

```text
{
  transmission: {
    id: string; claimTargetId: string; channel: "self_manual"; requestNo: string;
    status: "queued" | "sending" | "delivered" | "failed" | "canceled";
    attempt: integer;              // 재시도마다 +1
    receiverNumber: string | null; note: string | null; evidenceFileId: string | null;
    recordedAt: string;            // ISO 8601
  };
  replayed: boolean;
  targetStatus: "pending" | "document_ready" | "queued" | "sending" | "delivered" | "failed" | "canceled";
  claimStatus: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `forbidden`, 404 `not_found`(없는 대상·다른 조직)
- 이 경로: 400 `receiver_invalid`·`bad_evidence_file`·`delivery_invalid`, 409 `claim_not_sending`·`target_not_sendable`·`documents_missing`·`delivery_in_progress`·`delivery_final`·`delivery_rule`·`request_no_conflict`

### `getClaimDelivery`

`GET /v1/claims/{claimId}/delivery` — 청구의 보험사 대상별 상태와 전달 기록(시도 순), 대상 상태 집계.

- 인증: 액세스 토큰 + 조직 선택(tid). 권한 `claim.read`

**응답**

- `200` (`application/json`)

```text
{
  claimId: string;
  claimStatus: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  summary: { total: integer; delivered: integer; failed: integer; canceled: integer; inProgress: integer };
  targets: {
    claimTargetId: string; seq: integer; insurerId: integer;
    status: "pending" | "document_ready" | "queued" | "sending" | "delivered" | "failed" | "canceled";
    documentFileId: string | null; // 살아 있는 fax_bundle 문서의 파일 id(T2-5: 이 기기에서 복호화해 내려받는 데 쓴다)
    transmissions: Transmission[]; // recordDeliveryOutcome의 transmission과 같은 모양
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `forbidden`, 404 `not_found`
