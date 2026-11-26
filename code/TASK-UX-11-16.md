# TASK-UX-11·16 메모

변경: front/ui/src/{date-picker,status-badge,toggle-badge-group,inline-notice,empty-state,description-list,step-dialog}/{*.tsx,index.ts}, test/date-picker.test.tsx(추가), test/small-parts.test.tsx(신규).
기존 shadcn/date-picker.tsx는 그대로(parse/formatIsoDate 재사용). index.ts·exports 미수정.

## export 할 이름 (Master 연결용)
- ./date-picker: DatePicker(value/onChange는 string|null, min·max·clearable·onBlur), maskDate, formatIsoDate, parseIsoDate, DatePickerProps
- ./status-badge: StatusBadge, StatusTone
- ./toggle-badge-group: ToggleBadgeGroup, ToggleBadgeOption
- ./inline-notice: InlineNotice, InlineNoticeTone
- ./empty-state: EmptyState
- ./description-list: DescriptionList, DescriptionItem
- ./step-dialog: StepDialog

## 주의
- Notice는 `inline-notice/InlineNotice`로 개명(기존 src/Notice.tsx와 대소문자·이름 충돌 회피).
- 상태색 Tailwind 매핑은 front/web/src/app/global.css @theme inline에 이미 있음(변경 없음).
