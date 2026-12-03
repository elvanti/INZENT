import { Notice } from '@bozone/ui';

/** 요금·PG 가 정해지기 전(N6)이라 화면마다 예시임을 알린다 */
export function ExampleNotice() {
  return (
    <Notice tone="warning">요금과 결제 방식이 아직 정해지지 않았습니다. 예시 화면이며 실제로 결제되지 않습니다.</Notice>
  );
}
