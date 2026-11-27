# TASK-UX-21·22 구현 메모 (가볍게)

변경: `front/web/src/features/customers/components/{CustomerList,CustomerForm}.tsx`, `front/web/test/customers.test.tsx`(목록 table·RrnInput 라벨로 갱신).
- 목록: PageHeader + 검색 Input + 퍼널 아이콘 DropdownMenu(정렬) + 비활성 "일괄 업로드"(Tooltip "준비 중") + Table(행 h-10) + StatusBadge(성별) + EmptyState. 퍼널 아이콘은 lucide가 web 의존성에 없어 인라인 SVG.
- 폼: 2열 grid, Input 36px(h-9), RrnInput(analyze=@bozone/shared analyzeRrn·deriveFromRrn 래핑), 생년월일·성별 읽기 전용 파생. 저장·암호화·API 무변경. 성별은 파생값 우선(주민번호 없으면 기존값).
- 주소는 기존 입력칸 유지.
남은 이슈
- `customers.module.css`는 CustomerDetail·RecordPanels(UX-23 범위)가 아직 사용해 삭제하지 못함. List·Form의 import만 제거. UX-23에서 삭제.
- 필터: API에 필터 파라미터가 없어 드롭다운은 정렬만. 칩 없음.
- `pnpm verify`는 범위 밖 실패로 exit 0 아님: prettier(DisclosurePage·IndemnityCalcPage), coverage.test.tsx 2건.
