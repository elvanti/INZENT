# TASK-UX-13·14 변경 메모

신규 파일만 추가(기존 파일 미수정). index.ts 연결은 Master.

## export (연결할 줄)
- `./file-dropzone`: `FileDropzone`, `DEFAULT_MAX_FILES`, `DEFAULT_ACCEPT`, 타입 `FileDropzoneProps`, `FileDropzoneItem`
- `./customer-combobox`: `CustomerCombobox`, `SEARCH_DEBOUNCE_MS`, 타입 `CustomerComboboxProps`, `CustomerComboboxItem`

## 결정
- FileDropzone은 제어형: items(진행률 포함)를 부모가 주고 onFilesAdded(통과 파일만)·onReorder(from,to)·onRemove(id). 거부 사유는 내부 표시. 순서 변경: ↑↓ 버튼, 항목에서 Alt+위/아래.
- CustomerCombobox: Popover+Command(shouldFilter=false). 항목은 표시용 문자열(maskedPhone, consentLabel/Tone)을 받는다(shared 미import). 빈 결과에 onQuickCreate(q) 버튼과 quickCreateSlot.
## 남은 이슈
- pnpm verify 실패 2건은 타인 파일 rrn-otp-qr.test.tsx(OtpInput 붙여넣기)로 내 변경과 무관.
