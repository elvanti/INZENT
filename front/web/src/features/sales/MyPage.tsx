import { useSearchParams } from 'react-router';
import { PageHeader, Tabs } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { ConsultationsTab } from './components/ConsultationsTab';
import { MySummary } from './components/MySummary';
import { PerformanceTab } from './components/PerformanceTab';
import { ScheduleTab } from './components/ScheduleTab';
import { ProfileTab } from '../profile';
import { PushPanel } from '../push';

const TABS = ['consultations', 'schedule', 'performance', 'profile'] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string | null): v is Tab => (TABS as readonly (string | null)[]).includes(v);

/** 내 페이지(/my): 이달 요약·챙길 일과 상담 기록·일정·실적·프로필·명함 탭(?tab=) */
export function MyPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = isTab(raw) ? raw : 'consultations';
  const choose = (v: Tab) => setParams({ tab: v }, { replace: true });

  return (
    <>
      <PageHeader title="내 페이지" />
      <div className={page.stack}>
        {/* 일정 탭에는 챙길 일 전체가 있어 머리의 짧은 목록은 감춘다 */}
        <MySummary showTouches={tab !== 'schedule'} onMore={() => choose('schedule')} />
        <Tabs
          aria-label="내 영업 관리"
          value={tab}
          onValueChange={choose}
          items={[
            { value: 'consultations', label: '상담 기록', content: <ConsultationsTab /> },
            {
              value: 'schedule',
              label: '일정',
              content: (
                <div className={page.stack}>
                  <PushPanel />
                  <ScheduleTab />
                </div>
              ),
            },
            { value: 'performance', label: '실적', content: <PerformanceTab /> },
            { value: 'profile', label: '프로필·명함', content: <ProfileTab /> },
          ]}
        />
      </div>
    </>
  );
}
