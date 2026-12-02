// 파일 선택 UI만 담당한다. 암호화·업로드는 하지 않고 콜백으로 알린다(목록·진행률은 부모가 prop으로 준다).
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { Button } from '../../shadcn/button';
import { Progress } from '../../shadcn/progress';
import { cn } from '../../shadcn/utils';

const DEFAULT_MAX_FILES = 50;
const DEFAULT_ACCEPT = ['image/*', 'application/pdf'];

export interface FileDropzoneItem {
  id: string;
  file: File;
  /** 0~100. 없으면 진행률 표시 안 함. */
  progress?: number;
}

export interface FileDropzoneProps {
  items: FileDropzoneItem[];
  onFilesAdded: (files: File[]) => void;
  onReorder: (from: number, to: number) => void;
  onRemove: (id: string) => void;
  maxFiles?: number;
  maxBytes?: number;
  /** MIME 목록. `image/*` 와일드카드 허용. */
  accept?: string[];
  disabled?: boolean;
}

const mimeOk = (type: string, accept: string[]) =>
  accept.some((a) => (a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a));

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith('image/')) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url ? (
    <img src={url} alt="" className="size-10 rounded object-cover" />
  ) : (
    <span className="flex size-10 items-center justify-center rounded bg-muted text-xs">
      {file.type === 'application/pdf' ? 'PDF' : '파일'}
    </span>
  );
}

export function FileDropzone({
  items,
  onFilesAdded,
  onReorder,
  onRemove,
  maxFiles = DEFAULT_MAX_FILES,
  maxBytes = 20 * 1024 * 1024,
  accept = DEFAULT_ACCEPT,
  disabled,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rejects, setRejects] = useState<{ id: number; text: string }[]>([]);
  const seq = useRef(0);
  const [over, setOver] = useState(false);

  const add = (list: File[]) => {
    if (disabled || list.length === 0) return;
    const ok: File[] = [];
    const bad: { id: number; text: string }[] = [];
    const rej = (text: string) => bad.push({ id: seq.current++, text });
    for (const f of list) {
      if (!mimeOk(f.type, accept)) rej(`${f.name}: 허용되지 않는 형식입니다`);
      else if (f.size > maxBytes) rej(`${f.name}: 파일 크기가 한도(${Math.floor(maxBytes / 1048576)}MB)를 넘습니다`);
      else if (items.length + ok.length >= maxFiles) rej(`${f.name}: 최대 ${maxFiles}장까지 첨부할 수 있습니다`);
      else ok.push(f);
    }
    setRejects(bad);
    if (ok.length) onFilesAdded(ok);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(Array.from(e.dataTransfer.files));
  };
  const onPaste = (e: ClipboardEvent) => add(Array.from(e.clipboardData.files));
  const onKey = (i: number, e: KeyboardEvent) => {
    if (disabled || !e.altKey) return;
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : i;
    if (to === i || to < 0 || to >= items.length) return;
    e.preventDefault();
    onReorder(i, to);
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        data-slot="file-dropzone"
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label="파일 첨부: 클릭하거나 끌어놓거나 붙여넣기"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), inputRef.current?.click())}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        onPaste={onPaste}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed p-6 text-sm text-muted-foreground',
          over && 'border-primary bg-accent',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <span>사진·PDF를 끌어놓거나 클릭해서 선택하세요 (붙여넣기 가능)</span>
        <span className="text-xs">
          {items.length}/{maxFiles}장
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onClick={(e) => e.stopPropagation()}
          disabled={disabled}
          accept={accept.join(',')}
          data-testid="file-dropzone-input"
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>
      {rejects.length > 0 && (
        <ul role="alert" className="text-sm text-destructive">
          {rejects.map((r) => (
            <li key={r.id}>{r.text}</li>
          ))}
        </ul>
      )}
      <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto" aria-label="첨부 파일 목록">
        {items.map((it, i) => (
          <li
            key={it.id}
            tabIndex={0}
            aria-label={`${it.file.name}, ${i + 1}번째. Alt+위·아래 화살표로 순서 변경`}
            onKeyDown={(e) => onKey(i, e)}
            className="flex items-center gap-3 rounded-md border p-2"
          >
            <Thumb file={it.file} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{it.file.name}</div>
              {it.progress !== undefined && (
                <Progress value={it.progress} aria-label={`${it.file.name} 진행률`} className="mt-1 h-1.5" />
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || i === 0}
              onClick={() => onReorder(i, i - 1)}
              aria-label={`${it.file.name} 위로`}
            >
              ↑
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || i === items.length - 1}
              onClick={() => onReorder(i, i + 1)}
              aria-label={`${it.file.name} 아래로`}
            >
              ↓
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onRemove(it.id)}
              aria-label={`${it.file.name} 삭제`}
            >
              삭제
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
