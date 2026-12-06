import { PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';

/** 간병인 찾기: 자리만 둔다. 사용자가 따로 만드는 간병인 앱을 이 화면에 연결한다(2026-12-07 결정). */
export function CaregiverPage() {
  return (
    <div className={page.stack}>
      <PageHeader title="간병인 찾기" description="고객에게 맞는 간병인을 찾아 연결합니다." />
      <Panel title="준비 중">
        <p className={page.note}>간병인 찾기 서비스를 준비하고 있습니다. 연결되면 이 화면에서 바로 쓸 수 있습니다.</p>
      </Panel>
    </div>
  );
}
