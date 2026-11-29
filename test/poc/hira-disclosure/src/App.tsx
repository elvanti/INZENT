import { useCallback, useMemo, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  HIRA_DOC_LABEL,
  evaluateDisclosure,
  formatDisclosureReport,
  mergeHiraDocuments,
  parseHiraDocument,
  type DisclosureReport,
  type ParsedHiraDocument,
  type QuestionResult,
  type Verdict,
} from '@bozone/shared';
import { PdfOpenError } from './lib/pdf';
import { readPdfInBrowser } from './lib/pdf-browser';

type FileStatus = 'reading' | 'ok' | 'need-password' | 'wrong-password' | 'error';

interface LoadedFile {
  id: string;
  name: string;
  bytes: Uint8Array;
  status: FileStatus;
  doc?: ParsedHiraDocument;
  error?: string;
}

const STATUS_LABEL: Record<FileStatus, string> = {
  reading: '읽는 중',
  ok: '읽음',
  'need-password': '비밀번호 필요',
  'wrong-password': '비밀번호 틀림',
  error: '읽기 실패',
};

const VERDICT_LABEL: Record<Verdict, string> = { disclose: '고지', check: '확인', skip: '해당없음' };

function rowCount(d: ParsedHiraDocument): number {
  return d.basic.length + d.detail.length + d.prescriptions.length + d.summary.length;
}

async function openFile(bytes: Uint8Array, name: string, password: string): Promise<Partial<LoadedFile>> {
  try {
    const pages = await readPdfInBrowser(bytes, password);
    return { status: 'ok', doc: parseHiraDocument(pages, name), error: undefined };
  } catch (e) {
    if (e instanceof PdfOpenError) {
      if (e.code === 'NEED_PASSWORD') return { status: 'need-password', error: e.message };
      if (e.code === 'WRONG_PASSWORD') return { status: 'wrong-password', error: e.message };
      return { status: 'error', error: e.message };
    }
    return { status: 'error', error: e instanceof Error ? e.message : String(e) };
  }
}

export function App() {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [password, setPassword] = useState('');
  const [refDate, setRefDate] = useState('');
  const [inpatientMinDays, setInpatientMinDays] = useState(1);
  const [continuityGapDays, setContinuityGapDays] = useState(7);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);

  const patch = (id: string, p: Partial<LoadedFile>) =>
    setFiles((list) => list.map((f) => (f.id === id ? { ...f, ...p } : f)));

  const addFiles = useCallback(
    async (list: FileList | File[]) => {
      const pdfs = [...list].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
      const loaded = await Promise.all(
        pdfs.map(async (f) => ({
          id: crypto.randomUUID(),
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
          status: 'reading' as const,
        })),
      );
      setFiles((cur) => [...cur, ...loaded]);
      for (const f of loaded) patch(f.id, await openFile(f.bytes, f.name, password));
    },
    [password],
  );

  const retryLocked = async () => {
    for (const f of files.filter((x) => x.status !== 'ok')) {
      patch(f.id, { status: 'reading' });
      patch(f.id, await openFile(f.bytes, f.name, password));
    }
  };

  const result = useMemo((): { report?: DisclosureReport; error?: string } => {
    const docs = files.filter((f) => f.status === 'ok' && f.doc).map((f) => f.doc!);
    if (docs.length === 0) return {};
    try {
      const history = mergeHiraDocuments(docs);
      return {
        report: evaluateDisclosure(history, {
          referenceDate: refDate || undefined,
          inpatientMinDays,
          continuityGapDays,
        }),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [files, refDate, inpatientMinDays, continuityGapDays]);
  const report = result.report;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  };

  const copy = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(formatDisclosureReport(report));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="page">
      <header className="top">
        <h1>알릴의무 판정</h1>
        <p className="muted">
          심평원 &lsquo;내 진료정보 열람&rsquo; PDF를 넣으면 표준체·간편체 알릴의무 항목을 규칙으로 판정합니다. AI를 쓰지
          않고, 파일은 이 브라우저 메모리에서만 읽습니다(저장·전송 없음). 프로토타입이라 결과는 반드시 설계사가 확인합니다.
        </p>
      </header>

      <section className="card">
        <h2>1. 파일</h2>
        <div
          className={`drop ${dragging ? 'drag' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <p>
            PDF를 여기에 끌어 놓거나{' '}
            <label className="link" htmlFor="file-input">
              파일 고르기
            </label>
          </p>
          <p className="muted small">기본·세부진료정보, 처방조제정보, 진료정보요약. 파일 이름은 상관없이 내용으로 종류를 가립니다.</p>
          <input
            id="file-input"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
        <div className="row">
          <label htmlFor="pw">PDF 비밀번호</label>
          <input
            id="pw"
            type="password"
            autoComplete="off"
            placeholder="열람 때 정한 비밀번호(예: 생년월일 6자리)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" disabled={!files.some((f) => f.status === 'need-password' || f.status === 'wrong-password')} onClick={() => void retryLocked()}>
            잠긴 파일 다시 열기
          </button>
        </div>
        {files.length > 0 && (
          <table className="files">
            <thead>
              <tr>
                <th>파일</th>
                <th>판별한 종류</th>
                <th>줄 수</th>
                <th>상태</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td className="name">{f.name}</td>
                  <td>{f.doc ? HIRA_DOC_LABEL[f.doc.kind] : '-'}</td>
                  <td>{f.doc ? rowCount(f.doc) : '-'}</td>
                  <td>
                    <span className={`chip st-${f.status}`}>{STATUS_LABEL[f.status]}</span>
                    {f.doc?.printedOn && <span className="muted small"> 출력 {f.doc.printedOn}</span>}
                  </td>
                  <td>
                    <button type="button" className="ghost" onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))}>
                      빼기
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>2. 판정 기준</h2>
        <div className="grid3">
          <div className="field">
            <label htmlFor="ref">기준일</label>
            <input id="ref" type="date" value={refDate} onChange={(e) => setRefDate(e.target.value)} />
            <span className="muted small">비우면 PDF 출력일{report && !refDate ? ` (${report.referenceDate})` : ''}</span>
          </div>
          <div className="field">
            <label htmlFor="inp">표준체 5년 입원 기준(일 이상)</label>
            <input id="inp" type="number" min={1} value={inpatientMinDays} onChange={(e) => setInpatientMinDays(Number(e.target.value) || 1)} />
          </div>
          <div className="field">
            <label htmlFor="gap">&lsquo;계속하여&rsquo; 허용 간격(일)</label>
            <input id="gap" type="number" min={0} value={continuityGapDays} onChange={(e) => setContinuityGapDays(Math.max(0, Number(e.target.value)))} />
            <span className="muted small">같은 성분 처방 사이 빈 날이 이 이하이면 이어진 투약으로 봄(계속 치료는 진료 횟수)</span>
          </div>
        </div>
      </section>

      {result.error && <p className="error">{result.error}</p>}

      {report && (
        <>
          <section className="card">
            <div className="head-row">
              <h2>3. 결과</h2>
              <span className="muted small">
                기준일 {report.referenceDate} · 자료 {report.dataFrom} ~ {report.dataTo}
              </span>
              <button type="button" onClick={() => void copy()}>
                {copied ? '복사했어요' : '결과 글로 복사'}
              </button>
            </div>
            <div className="cols">
              <div>
                <h3>표준체</h3>
                {report.standard.map((q) => (
                  <Question key={q.id} q={q} />
                ))}
              </div>
              <div>
                <h3>간편체</h3>
                {report.simplified.map((q) => (
                  <Question key={q.id} q={q} />
                ))}
              </div>
            </div>
          </section>

          <section className="card">
            <h2>상병별 요약</h2>
            <table className="diseases">
              <thead>
                <tr>
                  <th>상병</th>
                  <th>기간</th>
                  <th>통원</th>
                  <th>입원</th>
                  <th>수술</th>
                  <th>최장 연속 투약</th>
                  <th>간편 주요 질병</th>
                </tr>
              </thead>
              <tbody>
                {report.diseases.map((d) => {
                  const m = d.medications[0];
                  return (
                    <tr key={d.groupKey}>
                      <td>
                        <b>{d.kcd}</b> {d.diseaseName}
                      </td>
                      <td className="nowrap">
                        {d.firstDate}
                        <br />~ {d.lastDate}
                      </td>
                      <td>{d.outpatientVisits}회</td>
                      <td>{d.inpatientStays.length ? d.inpatientStays.map((s) => `${s.date} ${s.days}일`).join(', ') : '-'}</td>
                      <td>{d.surgeries.length ? d.surgeries.map((s) => `${s.date} ${s.name}${s.level === 'check' ? '(확인)' : ''}`).join(', ') : '-'}</td>
                      <td>{m ? `${m.coveredDays}일 · ${m.drugNames[0] ?? m.ingredient}` : '-'}</td>
                      <td>{d.majorDisease ?? '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {(report.warnings.length > 0 || report.excluded.length > 0) && (
            <section className="card">
              <h2>주의</h2>
              <ul className="notes">
                {report.excluded.length > 0 && <li>치과 등 판정에서 뺀 기록 {report.excluded.length}건</li>}
                {report.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Question({ q }: { q: QuestionResult }) {
  const answerClass = q.answer === '예' ? 'yes' : q.answer === '확인 필요' ? 'check' : 'no';
  return (
    <article className="question">
      <div className="q-head">
        <span className="qid">{q.id}</span>
        <span className="q-label">{q.label}</span>
        <span className={`answer ${answerClass}`}>{q.answer}</span>
      </div>
      <div className="muted small">
        {q.from} ~ {q.to}
      </div>
      {q.findings.length > 0 && (
        <ul className="findings">
          {q.findings.map((f) => (
            <li key={f.groupKey}>
              <span className={`chip v-${f.verdict}`}>{VERDICT_LABEL[f.verdict]}</span> <b>{f.kcd}</b> {f.diseaseName}
              <ul>
                {f.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {q.notes.length > 0 && (
        <ul className="q-notes">
          {q.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </article>
  );
}
