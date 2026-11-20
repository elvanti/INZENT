// 인쇄·저장용 청구서. React 로 그려 문자열로 바꾸므로 보험사 이름 같은 바깥 값이 HTML 로 해석되지 않는다.
import type { PartyRole, RenderField, RenderModel } from '@bozone/shared';
import { MANDATORY_CONSENTS } from '../data/consents';
import type { Insurer } from '../data/insurers';
import { KEYS, SECTIONS } from '../domain/claim';
import { isImageDataUrl } from '../lib/dataUrl';

export interface PrintParty {
  role: PartyRole;
  label: string;
  name: string;
  rrn: string;
  phone: string;
  /** 서명 대상인지 */
  signature: boolean;
  signatureDataUrl: string | null;
}

export interface PrintAccount {
  bankName: string;
  accountNumber: string;
  holderName: string;
}

export interface PrintAttachment {
  name: string;
  category: string;
  pages: number;
}

export interface ClaimDocumentProps {
  insurers: readonly Insurer[];
  model: RenderModel;
  /** 이 청구에 필요한 당사자 전부(템플릿이 정한 순서) */
  parties: readonly PrintParty[];
  /** 고객 등록 계좌로 받을 때만 */
  registeredAccount: PrintAccount | null;
  attachments: readonly PrintAttachment[];
  claimDate: string;
  dental: boolean;
  dentalFormsFolderUrl: string;
}

const dash = (s: string) => s || '-';

export function dentalFormName(insurer: Insurer): string {
  return insurer.dentalFormFileName ?? `${insurer.name}_치과치료확인서.pdf`;
}

function displayValue({ value, options }: RenderField): string {
  if (value === undefined || value === null || value === '') return '-';
  if (typeof value === 'boolean') return value ? '예' : '아니오';
  const label = (v: unknown) => options.find((o) => o.value === String(v))?.label ?? String(v);
  return Array.isArray(value) ? value.map(label).join(', ') : label(value);
}

function SignatureImage({ src, alt }: { src: string | null; alt: string }) {
  if (!isImageDataUrl(src)) return <span>({alt})</span>;
  return <img src={src} alt={alt} style={{ height: 44, objectFit: 'contain' }} />;
}

function ClaimSheet({ insurer, ...p }: ClaimDocumentProps & { insurer: Insurer }) {
  const insured = p.parties.find((x) => x.role === 'insured');
  const title = p.dental ? '치아보험 보험금 청구서' : p.model.title;
  return (
    <section className="sheet">
      <div className="meta">
        <span>
          양식코드: {insurer.formCode} |{' '}
          {insurer.dispatchMode === 'direct_fax'
            ? `청구팩스: ${insurer.faxNumber ?? ''}`
            : `고객센터: ${insurer.callCenterPhone}`}
        </span>
        <span>청구일자: {p.claimDate}</span>
      </div>
      <h1>
        {insurer.name} — {title}
      </h1>

      <h3>기본 고객 정보</h3>
      <table>
        <tbody>
          <tr>
            <th style={{ width: '20%' }}>구분</th>
            <th style={{ width: '25%' }}>성명</th>
            <th style={{ width: '30%' }}>주민등록번호</th>
            <th style={{ width: '25%' }}>연락처</th>
          </tr>
          {p.parties.map((party) => (
            <tr key={party.role}>
              <td>
                <strong>{party.label}</strong>
              </td>
              <td>{dash(party.name)}</td>
              <td>{dash(party.rrn)}</td>
              <td>{dash(party.phone)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {p.model.sections.map((section) => (
        <div key={section.key}>
          <h3>{section.label}</h3>
          <table>
            <tbody>
              {section.fields.map((rf) => (
                <tr key={rf.field.key}>
                  <th style={{ width: '30%' }}>{rf.field.label}</th>
                  <td>{displayValue(rf)}</td>
                </tr>
              ))}
              {section.key === SECTIONS.payout && p.registeredAccount && (
                <tr>
                  <th>수익자 지급계좌 (등록계좌)</th>
                  <td>
                    <strong>
                      {p.registeredAccount.bankName} {p.registeredAccount.accountNumber}
                    </strong>{' '}
                    (예금주: {p.registeredAccount.holderName})
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ))}

      <div className="consent-box">
        <strong>개인(신용)정보 수집·이용·조회·제공 및 민감정보 처리 필수동의</strong>
        <ul>
          {MANDATORY_CONSENTS.map((c) => (
            <li key={c.id}>
              <strong>[☑ 동의함]</strong> {c.title} <span className="muted">({c.legalBasis})</span>
            </li>
          ))}
        </ul>
        <div className="consent-sign">
          <span>
            개인정보 처리 동의자: <strong>{dash(insured?.name ?? '')}</strong>
          </span>
          <span className="inline-sign">
            동의 서명: <SignatureImage src={insured?.signatureDataUrl ?? null} alt="피보험자 서명" />
          </span>
        </div>
      </div>

      <h3>함께 내는 청구 서류</h3>
      <ul className="attachments">
        {p.dental && (
          <li>
            필수양식: <strong>[{dentalFormName(insurer)}]</strong> (보험사 치과치료확인서)
          </li>
        )}
        {p.attachments.map((a, index) => (
          <li key={`${index}-${a.name}`}>
            첨부 #{index + 1}: <strong>{a.category}</strong> — {a.name} ({a.pages}매)
          </li>
        ))}
        {!p.dental && p.attachments.length === 0 && <li>별도 첨부파일 없음</li>}
      </ul>

      <h3>자필서명 확인란</h3>
      <div className="sig-grid">
        {p.parties
          .filter((party) => party.signature)
          .map((party) => (
            <div className="sig-box" key={party.role}>
              <div>
                <strong>{party.label} 자필서명</strong> — 성명: {dash(party.name)}
              </div>
              <div className="sig-slot">
                <SignatureImage src={party.signatureDataUrl} alt={`${party.label} 서명`} />
              </div>
            </div>
          ))}
      </div>
    </section>
  );
}

/**
 * 치과치료확인서 참고 서식. 보험사가 정한 원본 양식이 아니라 공통 항목만 담은 서식이다.
 * 보험사 원본 양식 이미지를 올려 두었으면 그 이미지를 아래에 붙인다.
 */
function DentalSheet({ insurer, ...p }: ClaimDocumentProps & { insurer: Insurer }) {
  const insured = p.parties.find((x) => x.role === 'insured');
  const text = (key: string) => (typeof p.model.values[key] === 'string' ? (p.model.values[key] as string) : '');
  const formName = dentalFormName(insurer);
  return (
    <section className="sheet">
      <div className="meta">
        <span>보험사 원본 양식 파일: {formName}</span>
        <span>양식 폴더: {insurer.dentalFormUrl ?? p.dentalFormsFolderUrl}</span>
      </div>
      <h1>{insurer.name} — 치과치료확인서 (공통 서식)</h1>

      <h3>1. 환자(피보험자) 인적사항</h3>
      <table>
        <tbody>
          <tr>
            <th style={{ width: '20%' }}>환자 성명</th>
            <td style={{ width: '30%' }}>
              <strong>{dash(insured?.name ?? '')}</strong>
            </td>
            <th style={{ width: '20%' }}>주민등록번호</th>
            <td style={{ width: '30%' }}>{dash(insured?.rrn ?? '')}</td>
          </tr>
          <tr>
            <th>연락처</th>
            <td>{dash(insured?.phone ?? '')}</td>
            <th>진료(발치/보철)일자</th>
            <td>{text(KEYS.date) || p.claimDate}</td>
          </tr>
        </tbody>
      </table>

      <h3>2. 치아번호 표시 (FDI 치식표 — 영구치)</h3>
      <table className="teeth">
        <tbody>
          <tr>
            <th>상악 우측 (Upper Right)</th>
            <th>상악 좌측 (Upper Left)</th>
          </tr>
          <tr>
            <td>18 17 16 15 14 13 12 11</td>
            <td>21 22 23 24 25 26 27 28</td>
          </tr>
          <tr>
            <td>48 47 46 45 44 43 42 41</td>
            <td>31 32 33 34 35 36 37 38</td>
          </tr>
          <tr>
            <th>하악 우측 (Lower Right)</th>
            <th>하악 좌측 (Lower Left)</th>
          </tr>
        </tbody>
      </table>

      <h3>3. 치아별 진단명 및 세부 치과치료 확인 내역</h3>
      <table>
        <tbody>
          <tr>
            <th style={{ width: '28%' }}>치료 구분 항목</th>
            <td>
              □ 충전(아말감/GI/레진/인레이·온레이) &nbsp; □ 크라운 &nbsp; □ 치수치료(신경치료)
              <br />□ 발치 &nbsp; □ 임플란트 &nbsp; □ 브릿지 &nbsp; □ 틀니(가철성의치) &nbsp; □ 치주/스케일링
            </td>
          </tr>
          <tr>
            <th>기재된 치아번호·청구사유</th>
            <td>
              <strong>{dash(text(KEYS.detail))}</strong>
            </td>
          </tr>
        </tbody>
      </table>

      <div className="consent-box">
        <strong>진료기록 열람 및 사본발급 동의</strong>
        <div className="consent-sign plain">
          <span>
            환자(위임인): <strong>{dash(insured?.name ?? '')}</strong> (작성일: {p.claimDate})
          </span>
          <span className="inline-sign">
            자필서명: <SignatureImage src={insured?.signatureDataUrl ?? null} alt="피보험자 서명" />
          </span>
        </div>
      </div>

      <div className="sig-grid">
        <div className="sig-box">
          <div>
            <strong>치과의료기관명 / 면허번호 (치과의원 확인란)</strong>
          </div>
          <div className="sig-slot muted">의료기관 직인 / 담당 치과의사 서명 (인)</div>
        </div>
      </div>

      {isImageDataUrl(insurer.dentalFormDataUrl) && (
        <div className="original-form">
          <div className="muted">[등록된 보험사 원본 양식: {formName}]</div>
          <img src={insurer.dentalFormDataUrl} alt={formName} />
        </div>
      )}
    </section>
  );
}

export function ClaimDocument(props: ClaimDocumentProps) {
  return (
    <>
      {props.insurers.map((insurer) => (
        <div key={insurer.id}>
          <ClaimSheet {...props} insurer={insurer} />
          {props.dental && <DentalSheet {...props} insurer={insurer} />}
        </div>
      ))}
    </>
  );
}

export const PRINT_CSS = `
  body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; color: #0f172a; margin: 0; padding: 20px; line-height: 1.5; background: #fff; }
  .sheet { max-width: 800px; margin: 0 auto 36px; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; page-break-after: always; }
  body > div:last-child > .sheet:last-child { page-break-after: auto; margin-bottom: 0; }
  h1 { font-size: 20px; margin: 6px 0 12px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; }
  h3 { font-size: 13px; margin: 14px 0 6px; color: #1e293b; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; white-space: pre-wrap; }
  th { background: #f8fafc; font-weight: 700; }
  .teeth th, .teeth td { text-align: center; width: 50%; font-family: monospace; }
  .teeth td { letter-spacing: 2px; }
  .meta { font-size: 11.5px; color: #475569; display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .muted { color: #64748b; }
  .consent-box { border: 1px solid #94a3b8; background: #f8fafc; padding: 10px 12px; border-radius: 6px; font-size: 11.5px; margin-top: 12px; }
  .consent-box ul { margin: 6px 0 0; padding-left: 18px; }
  .consent-sign { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  .consent-sign.plain { border-top: none; padding-top: 0; margin-top: 6px; }
  .inline-sign { display: inline-flex; align-items: center; gap: 8px; }
  .attachments { font-size: 12px; margin: 4px 0 12px; }
  .sig-grid { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; }
  .sig-box { flex: 1 1 45%; border: 1px solid #94a3b8; padding: 10px; border-radius: 6px; font-size: 12px; }
  .sig-slot { margin-top: 6px; height: 50px; display: flex; align-items: center; justify-content: center; background: #fff; border: 1px dashed #cbd5e1; }
  .original-form { margin-top: 12px; border: 1px solid #94a3b8; padding: 8px; border-radius: 6px; text-align: center; font-size: 11px; }
  .original-form img { max-width: 100%; max-height: 760px; object-fit: contain; margin-top: 6px; }
  @media print {
    body { padding: 0; }
    .sheet { border: none; padding: 8px; margin: 0; }
  }
`;
