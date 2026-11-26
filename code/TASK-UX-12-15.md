# TASK-UX-12·15 메모

## 변경 파일
- packages/shared/src/customers/rrn.ts (신규: `analyzeRrn`, `rrnChecksumOk`, `RrnAnalysis`), customers/index.ts에 export 한 줄(루트 src/index.ts는 안 건드림; 기존 `deriveFromRrn` 재사용)
- packages/shared/test/rrn.test.ts
- front/ui/src/rrn-input/**, otp-input/**, qr-code/**, front/ui/test/rrn-otp-qr.test.tsx

## export할 이름 (index.ts 연결은 Master)
`RrnInput`, `RrnInputProps`, `RrnValue`, `RrnAnalysisResult`(rrn-input) / `OtpInput`, `OTP_LENGTH`, `OtpInputProps`(otp-input) / `QrCode`, `QrCodeProps`(qr-code)

## 결정
- front/ui는 `@bozone/shared`·`qrcode` 의존성이 없다. 그래서 RrnInput은 `analyze(front6, back7) => {valid, warning?}` prop을, QrCode는 `toDataUrl(text) => Promise<string>` prop을 받는다. web에서 `analyzeRrn`(valid = derived != null, warning = checksumOk === false)과 `QRCode.toDataURL`을 넘긴다. 체크섬은 경고만.
- input-otp 1.5.0은 마운트 시 `<style id="input-otp-style">`을 head에 주입함(소스 확인) -> CSP 위반이라 OtpInput은 6칸 자체 구현(shadcn input-otp는 쓰지 않음).
- 선택 사항: front/ui에 `qrcode`(+`@types/qrcode`)·`@bozone/shared` 의존성 추가 승인 시 prop 기본값으로 연결 가능(pnpm store에 qrcode 1.5.4 있음).

## 검증
`pnpm verify` exit 0, shared rrn 3건·ui 3건 통과.
