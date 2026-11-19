// 엄격 CSP 초기화(TASK-097) — main.tsx의 첫 import여야 한다(ES 모듈은 import 순서대로 실행).
// zod v4는 스키마를 **정의하는 순간** `Function('')`로 eval 가능 여부를 떠본다 → CSP(unsafe-eval 없음)가 막고 위반 보고가 남는다.
// 그래서 zod만 import해 jitless를 켜고, 스키마를 가진 다른 모듈(@bozone/shared 등)보다 먼저 실행되게 한다. 검증 결과는 같고 느린 경로만 쓴다.
import { z } from 'zod';

z.config({ jitless: true });
