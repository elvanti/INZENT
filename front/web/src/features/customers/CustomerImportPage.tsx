import { useState } from 'react';
import { Link } from 'react-router';
import { buildImportReport, importTemplateHeaders, type ImportReport } from '@inzent/shared';
import { Button, Checkbox, ChevronLeftIcon, DownloadIcon, InlineNotice, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { downloadText } from './browser';
import { importCustomers, type ImportOutcome, type ImportRow } from './flows';
import { fixSheetCells, readSheet, SheetError, templateCsv } from './model/sheet';
import { useAppDispatch } from '../../state/store';
import { errorOf } from '../../platform/api/errors';

interface Loaded {
  fileName: string;
  table: string[][];
  report: ImportReport;
}

/** 엑셀(.xlsx)·CSV 파일에서 검증을 통과한 행을 등록할 행으로 바꾼다(주민번호 전체는 원래 칸에서 숫자만 꺼낸다) */
export function rowsToImport(loaded: Loaded): ImportRow[] {
  const col = loaded.report.headers.rrnFullColumn;
  return loaded.report.rows.flatMap((r) => {
    if (!r.ok || !r.value) return [];
    const digits = col === null ? '' : (loaded.table[r.rowNumber - 1]?.[col] ?? '').replace(/\D/g, '');
    return [{ rowNumber: r.rowNumber, fields: r.value, rrn: digits.length === 13 ? digits : null }];
  });
}

/** 고객 엑셀 일괄 등록(F04): 양식 받기 → 파일 검증 → 등록 */
export function CustomerImportPage() {
  const dispatch = useAppDispatch();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<ImportOutcome[] | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const toImport = loaded ? rowsToImport(loaded) : [];
  const busy = progress !== null && outcomes === null && runError === null;

  async function onFile(file: File) {
    setLoaded(null);
    setOutcomes(null);
    setRunError(null);
    setProgress(null);
    setReadError(null);
    try {
      const table = fixSheetCells(await readSheet(file.name, new Uint8Array(await file.arrayBuffer())));
      setLoaded({ fileName: file.name, table, report: buildImportReport(table, []) });
    } catch (e) {
      setReadError(
        e instanceof SheetError ? e.message : '파일을 읽지 못했습니다. 엑셀(.xlsx)이나 CSV로 저장해 주세요.',
      );
    }
  }

  async function onRun() {
    setProgress(0);
    setOutcomes(null);
    setRunError(null);
    try {
      setOutcomes(await dispatch(importCustomers(toImport, { allowDuplicate, onProgress: setProgress })));
    } catch (e) {
      setRunError(errorOf(e).message);
    }
  }

  const created = outcomes?.filter((o) => o.status === 'created') ?? [];
  const duplicates = outcomes?.filter((o) => o.status === 'duplicate') ?? [];
  const failed = outcomes?.flatMap((o) => (o.status === 'failed' ? [o] : [])) ?? [];
  const notes = created.flatMap((o) => (o.status === 'created' && o.note ? [{ row: o.rowNumber, note: o.note }] : []));
  const report = loaded?.report;
  const badRows = report?.rows.filter((r) => !r.ok) ?? [];
  const warnRows = report?.rows.filter((r) => r.ok && r.duplicateOfRows.length > 0) ?? [];

  return (
    <>
      <Link to="/customers" className={page.backLink}>
        <ChevronLeftIcon aria-hidden="true" />
        고객 목록
      </Link>
      <PageHeader title="고객 일괄 등록" />
      <div className={page.stack}>
        <Panel title="1. 양식 받기">
          <p className={page.note}>
            첫 줄은 머리글입니다. &apos;이름&apos; 열은 꼭 있어야 하고, 나머지 열은 있는 것만 등록합니다. 한 번에{' '}
            1,000행까지 올릴 수 있습니다.
          </p>
          <div>
            <Button
              variant="secondary"
              icon={<DownloadIcon />}
              onClick={() => downloadText(templateCsv(importTemplateHeaders()), '고객-일괄등록-양식.csv')}
            >
              양식(CSV) 받기
            </Button>
          </div>
        </Panel>

        <Panel title="2. 파일 올리기">
          <label className={page.fileLabel}>
            <span>엑셀(.xlsx)·CSV 파일 고르기</span>
            <input
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onFile(f);
              }}
            />
          </label>
          {readError ? (
            <InlineNotice role="alert" tone="danger">
              {readError}
            </InlineNotice>
          ) : null}
          {report?.fatal ? (
            <InlineNotice role="alert" tone="danger">
              {report.fatal}
            </InlineNotice>
          ) : null}
          {report && !report.fatal ? (
            <>
              <p role="status" className={page.note}>
                {loaded?.fileName}: {report.summary.total}행 중 등록 가능 {report.summary.ok}행, 오류{' '}
                {report.summary.failed}행
                {report.summary.skippedBlank > 0 ? `, 빈 행 ${report.summary.skippedBlank}행 건너뜀` : ''}
              </p>
              {report.headers.unknownHeaders.length > 0 ? (
                <p className={page.hint}>모르는 열은 무시합니다: {report.headers.unknownHeaders.join(', ')}</p>
              ) : null}
              {badRows.length > 0 ? (
                <div className={page.tableWrap}>
                  <table className={page.table} aria-label="오류 행">
                    <thead>
                      <tr>
                        <th>행</th>
                        <th>오류</th>
                      </tr>
                    </thead>
                    <tbody>
                      {badRows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td>{r.rowNumber}</td>
                          <td className={page.cellWrap}>{r.errors.map((e) => e.message).join(' / ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {warnRows.length > 0 ? (
                <p className={page.hint}>
                  파일 안에서 겹치는 행:{' '}
                  {warnRows.map((r) => `${r.rowNumber}행(${r.duplicateOfRows.join('·')}행과)`).join(', ')}
                </p>
              ) : null}
            </>
          ) : null}
        </Panel>

        {report && !report.fatal ? (
          <Panel title="3. 등록">
            <Checkbox
              label="이미 등록된 고객과 겹쳐 보여도 등록"
              help="끄면 이름·연락처·생년월일이 겹치는 고객은 건너뜁니다."
              checked={allowDuplicate}
              onCheckedChange={setAllowDuplicate}
              disabled={busy}
            />
            <div>
              <Button onClick={() => void onRun()} disabled={busy || toImport.length === 0 || outcomes !== null}>
                {toImport.length}명 등록
              </Button>
            </div>
            {busy ? (
              <p role="status" className={page.note}>
                등록 중… {progress}/{toImport.length}
              </p>
            ) : null}
            {runError ? (
              <InlineNotice role="alert" tone="danger">
                {runError}
              </InlineNotice>
            ) : null}
            {outcomes ? (
              <>
                <p role="status" className={page.note}>
                  등록 {created.length}명, 중복으로 건너뜀 {duplicates.length}명, 실패 {failed.length}명
                </p>
                {duplicates.length > 0 ? (
                  <p className={page.hint}>건너뛴 행: {duplicates.map((o) => o.rowNumber).join(', ')}</p>
                ) : null}
                {failed.length > 0 || notes.length > 0 ? (
                  <ul className={page.bullets}>
                    {failed.map((o) => (
                      <li key={`f${o.rowNumber}`}>
                        {o.rowNumber}행: {o.message}
                      </li>
                    ))}
                    {notes.map((n) => (
                      <li key={`n${n.row}`}>
                        {n.row}행: {n.note}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p>
                  <Link to="/customers">고객 목록으로</Link>
                </p>
              </>
            ) : null}
          </Panel>
        ) : null}
      </div>
    </>
  );
}
