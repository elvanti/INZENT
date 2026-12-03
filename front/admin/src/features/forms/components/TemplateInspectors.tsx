// 템플릿 편집기의 속성 창: 기본 정보·구역·항목·당사자. 고친 값은 바로 위로 올려 보내고 검사는 편집 화면이 한다.
import { Button, Checkbox, Select, Textarea, TextField } from '@bozone/ui';
import { FIELD_TYPES, PARTY_ROLES, type Condition, type FieldType, type PartyRole } from '@bozone/shared';
import { useEffect, useState } from 'react';
import {
  changeFieldType,
  conditionKeys,
  FIELD_TYPE_LABEL,
  isChoice,
  referencesTo,
  ROLE_LABEL,
  type Tpl,
  type TplField,
  type TplParty,
} from '../model/template-edit';
import { ColumnsEditor } from './ColumnsEditor';
import { ConditionEditor } from './ConditionEditor';
import { ListField } from './ListField';
import { OptionsEditor } from './OptionsEditor';
import styles from './edit.module.css';

/** 값이 undefined 면 속성을 뺀다(JSON 을 깔끔하게, 서버 검사는 없는 속성을 기본값으로 본다) */
function put<T extends object, K extends keyof T>(o: T, k: K, v: T[K] | undefined): T {
  const next = { ...o };
  if (v === undefined || v === '') delete next[k];
  else next[k] = v;
  return next;
}

/** 칸을 벗어날 때 반영하는 글자 칸(key 처럼 칠 때마다 바꾸면 곤란한 값) */
function CommitField({
  label,
  value,
  onCommit,
  disabled,
  help,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  disabled?: boolean;
  help?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <TextField
      label={label}
      value={text}
      disabled={disabled}
      help={help}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

type Mode = 'no' | 'always' | 'when';
const MODE_OPTIONS = [
  { value: 'no', label: '필수 아님' },
  { value: 'always', label: '항상 필수' },
  { value: 'when', label: '조건이 맞을 때 필수' },
];

/** 필수 여부: 아님·항상·조건부(required 와 required_when 은 함께 둘 수 없다) */
function RequiredEditor<T extends { required?: boolean; required_when?: Condition }>({
  value,
  onChange,
  tpl,
  self,
  locked,
}: {
  value: T;
  onChange: (next: T) => void;
  tpl: Tpl;
  self?: string;
  locked?: boolean;
}) {
  const mode: Mode = value.required_when ? 'when' : value.required ? 'always' : 'no';
  const first = conditionKeys(tpl, self)[0]?.value;
  return (
    <>
      <Select
        label="필수"
        value={mode}
        disabled={locked}
        onValueChange={(m) => {
          let next = put(put(value, 'required', m === 'always' ? true : undefined), 'required_when', undefined);
          if (m === 'when' && first) next = { ...next, required_when: { field: first, filled: true } };
          onChange(next);
        }}
        options={MODE_OPTIONS}
      />
      {value.required_when ? (
        <ConditionEditor
          value={value.required_when}
          tpl={tpl}
          self={self}
          onChange={(c) => onChange(put(value, 'required_when', c))}
        />
      ) : null}
    </>
  );
}

export function HeaderInspector({ tpl, onChange }: { tpl: Tpl; onChange: (t: Tpl) => void }) {
  return (
    <div className={styles.stack}>
      <TextField label="제목" value={tpl.title} onChange={(e) => onChange({ ...tpl, title: e.target.value })} />
      <ListField
        label="청구 기본값 key(조건에서 쓰는 템플릿 밖 값, 쉼표로)"
        value={tpl.contextKeys ?? []}
        parse={(s) => s}
        onChange={(contextKeys) => onChange({ ...tpl, contextKeys })}
      />
      <TextField
        label="첨부 최대 쪽수"
        type="number"
        value={tpl.attachments.maxPages}
        onChange={(e) => onChange({ ...tpl, attachments: { ...tpl.attachments, maxPages: Number(e.target.value) } })}
      />
      <Textarea
        label="함께 내면 좋은 서류(한 줄에 하나)"
        value={(tpl.attachments.recommendedDocs ?? []).join('\n')}
        onChange={(e) =>
          onChange({
            ...tpl,
            attachments: {
              ...tpl.attachments,
              recommendedDocs: e.target.value.split('\n').filter((l) => l.trim() !== ''),
            },
          })
        }
      />
    </div>
  );
}

export function SectionInspector({
  section,
  fieldCount,
  onChange,
  onRename,
  onMove,
  onDelete,
}: {
  section: Tpl['sections'][number];
  fieldCount: number;
  onChange: (s: Tpl['sections'][number]) => void;
  onRename: (key: string) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
}) {
  return (
    <div className={styles.stack}>
      <CommitField label="key" value={section.key} onCommit={onRename} help="바꾸면 이 구역 항목도 따라갑니다." />
      <TextField label="이름" value={section.label} onChange={(e) => onChange({ ...section, label: e.target.value })} />
      <Textarea
        label="설명"
        rows={2}
        value={section.description ?? ''}
        onChange={(e) => onChange(put(section, 'description', e.target.value))}
      />
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => onMove(-1)}>
          위로
        </Button>
        <Button variant="secondary" onClick={() => onMove(1)}>
          아래로
        </Button>
        <Button variant="secondary" disabled={fieldCount > 0} onClick={onDelete}>
          구역 지우기
        </Button>
      </div>
      {fieldCount > 0 ? <p className={styles.hint}>항목 {fieldCount}개가 있어 지울 수 없습니다.</p> : null}
    </div>
  );
}

export function FieldInspector({
  field,
  tpl,
  keyLocked,
  onChange,
  onRename,
  onMove,
  onDelete,
}: {
  field: TplField;
  tpl: Tpl;
  /** 이전 게시본에 있던 key 는 바꾸지 않는다(배치·청구 값이 이 key 를 쓴다) */
  keyLocked: boolean;
  onChange: (f: TplField) => void;
  onRename: (key: string) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
}) {
  const set = <K extends keyof TplField>(k: K, v: TplField[K] | undefined) => onChange(put(field, k, v));
  const num = (s: string) => (s === '' ? undefined : Number(s));
  const refs = referencesTo(tpl, field.key);
  const choice = isChoice(field.type);
  return (
    <div className={styles.stack}>
      <CommitField
        label="key"
        value={field.key}
        disabled={keyLocked}
        onCommit={onRename}
        help={keyLocked ? '게시된 항목의 key 는 바꾸지 않습니다. 이름(label)은 바꿔도 됩니다.' : '영문 소문자·숫자·_'}
      />
      <TextField label="이름" value={field.label} onChange={(e) => set('label', e.target.value)} />
      <div className={styles.grid}>
        <Select
          label="종류"
          value={field.type}
          onValueChange={(v) => v && onChange(changeFieldType(field, v as FieldType))}
          options={FIELD_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_LABEL[t] }))}
        />
        <Select
          label="구역"
          value={field.section}
          onValueChange={(v) => v && set('section', v)}
          options={tpl.sections.map((s) => ({ value: s.key, label: s.label }))}
        />
      </div>
      <RequiredEditor value={field} onChange={onChange} tpl={tpl} self={field.key} />
      <Checkbox
        label="조건이 맞을 때만 보이기"
        checked={field.visible_when !== undefined}
        onCheckedChange={(on) => {
          const first = conditionKeys(tpl, field.key)[0]?.value;
          set('visible_when', on && first ? { field: first, filled: true } : undefined);
        }}
      />
      {field.visible_when ? (
        <ConditionEditor
          value={field.visible_when}
          tpl={tpl}
          self={field.key}
          onChange={(c) => set('visible_when', c)}
        />
      ) : null}
      <TextField
        label="입력 예시"
        value={field.placeholder ?? ''}
        onChange={(e) => set('placeholder', e.target.value)}
      />
      <TextField label="안내 문구" value={field.helpText ?? ''} onChange={(e) => set('helpText', e.target.value)} />
      {field.type !== 'rows' ? (
        <Checkbox
          label="민감 정보(따로 암호화해 저장)"
          checked={field.type === 'rrn' || (field.sensitive ?? false)}
          disabled={field.type === 'rrn'}
          onCheckedChange={(v) => set('sensitive', v || undefined)}
        />
      ) : null}
      {field.type === 'text' || field.type === 'textarea' ? (
        <TextField
          label="최대 글자 수"
          type="number"
          value={field.maxLength ?? ''}
          onChange={(e) => set('maxLength', num(e.target.value))}
        />
      ) : null}
      {field.type === 'number' ? (
        <div className={styles.grid}>
          <TextField
            label="최소"
            type="number"
            value={field.min ?? ''}
            onChange={(e) => set('min', num(e.target.value))}
          />
          <TextField
            label="최대"
            type="number"
            value={field.max ?? ''}
            onChange={(e) => set('max', num(e.target.value))}
          />
        </div>
      ) : null}
      {choice ? (
        <>
          <Select
            label="선택지 출처"
            value={field.codeGroup !== undefined ? 'code' : 'options'}
            onValueChange={(v) =>
              onChange(
                v === 'code'
                  ? put({ ...field, codeGroup: field.codeGroup ?? 'code_group' }, 'options', undefined)
                  : put(
                      { ...field, options: field.options ?? [{ value: 'option_1', label: '선택지 1' }] },
                      'codeGroup',
                      undefined,
                    ),
              )
            }
            options={[
              { value: 'options', label: '여기서 정한 선택지' },
              { value: 'code', label: '공통 코드 묶음(codeGroup)' },
            ]}
          />
          {field.codeGroup !== undefined ? (
            <TextField
              label="코드 묶음"
              value={field.codeGroup}
              onChange={(e) => onChange({ ...field, codeGroup: e.target.value })}
            />
          ) : (
            <OptionsEditor options={field.options ?? []} onChange={(o) => onChange({ ...field, options: o })} />
          )}
        </>
      ) : null}
      {field.type === 'rows' ? (
        <>
          <TextField
            label="최대 행 수(1~50)"
            type="number"
            value={field.maxRows ?? ''}
            onChange={(e) => set('maxRows', num(e.target.value))}
          />
          <ColumnsEditor columns={field.columns ?? []} onChange={(c) => onChange({ ...field, columns: c })} />
        </>
      ) : null}
      <TextField
        label="화면 위젯(선택, 앱이 아는 이름만)"
        value={field.widget ?? ''}
        onChange={(e) => set('widget', e.target.value)}
      />
      <Checkbox
        label="더 이상 받지 않음(deprecated)"
        checked={field.deprecated ?? false}
        onCheckedChange={(v) => set('deprecated', v || undefined)}
      />
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => onMove(-1)}>
          위로
        </Button>
        <Button variant="secondary" onClick={() => onMove(1)}>
          아래로
        </Button>
        <Button variant="secondary" onClick={onDelete}>
          항목 지우기
        </Button>
      </div>
      {refs.length ? <p className={styles.hint}>이 항목을 조건에서 씀: {refs.join(', ')}</p> : null}
      {keyLocked ? (
        <p className={styles.hint}>
          게시된 항목을 지우면 이 key 를 쓰는 배치 칸이 저장 검사에서 걸립니다. 받지 않으려면 deprecated 를 쓰세요.
        </p>
      ) : null}
    </div>
  );
}

export function PartyInspector({
  party,
  tpl,
  onChange,
  onRole,
  onMove,
  onDelete,
}: {
  party: TplParty;
  tpl: Tpl;
  onChange: (p: TplParty) => void;
  onRole: (role: PartyRole) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
}) {
  const used = new Set(tpl.parties.map((p) => p.role));
  const insured = party.role === 'insured';
  return (
    <div className={styles.stack}>
      <Select
        label="역할"
        value={party.role}
        disabled={insured}
        onValueChange={(v) => v && onRole(v as PartyRole)}
        options={PARTY_ROLES.filter((r) => r === party.role || !used.has(r)).map((r) => ({
          value: r,
          label: `${ROLE_LABEL[r]} (${r})`,
        }))}
      />
      <TextField label="이름" value={party.label} onChange={(e) => onChange({ ...party, label: e.target.value })} />
      <RequiredEditor value={party} onChange={onChange} tpl={tpl} locked={insured} />
      <Checkbox
        label="서명 대상"
        checked={party.signature ?? false}
        onCheckedChange={(v) => onChange(put(party, 'signature', v || undefined))}
      />
      <div className={styles.stack}>
        <span className={styles.hint}>"○○와 같음"으로 대신할 수 있는 역할</span>
        <div className={styles.row}>
          {tpl.parties
            .filter((p) => p.role !== party.role)
            .map((p) => (
              <Checkbox
                key={p.role}
                label={p.label}
                checked={party.same_as?.includes(p.role) ?? false}
                onCheckedChange={(on) => {
                  const next = on
                    ? [...(party.same_as ?? []), p.role]
                    : (party.same_as ?? []).filter((r) => r !== p.role);
                  onChange(put(party, 'same_as', next.length ? next : undefined));
                }}
              />
            ))}
        </div>
      </div>
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => onMove(-1)}>
          위로
        </Button>
        <Button variant="secondary" onClick={() => onMove(1)}>
          아래로
        </Button>
        <Button variant="secondary" disabled={insured} onClick={onDelete}>
          당사자 지우기
        </Button>
      </div>
      {insured ? <p className={styles.hint}>피보험자는 항상 필수이고 지울 수 없습니다.</p> : null}
    </div>
  );
}
