import { useEffect, useState, type FormEvent } from 'react';
import { Button, Checkbox, Notice, Panel, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useDeleteFaxSettingMutation, useGetFaxSettingQuery, useSaveFaxSettingMutation } from '../api';

/**
 * 조직 팩스(팝빌) 설정: 대표·관리자가 조직의 팝빌 연동 정보를 한 번 넣으면 구성원 모두가 그 계정으로 팩스를 보낸다(요금도 그 계정).
 * 비밀 키는 서버가 확인(팝빌 토큰 받기)한 뒤 감싸 저장하고 다시 보여 주지 않는다. 바꿀 때 비워 두면 저장된 키를 그대로 쓴다.
 */
/** personal: 개인(solo) 사용자 — 본인 팝빌 계정으로 본인이 보낸다 */
export function FaxSettingSection({ personal = false }: { personal?: boolean }) {
  const toast = useToast();
  const q = useGetFaxSettingQuery();
  const [save, { isLoading: saving }] = useSaveFaxSettingMutation();
  const [remove, { isLoading: removing }] = useDeleteFaxSettingMutation();
  const s = q.data;
  const [linkId, setLinkId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [corpNum, setCorpNum] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [testMode, setTestMode] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!s?.configured) return;
    setLinkId(s.linkId ?? '');
    setCorpNum(s.corpNum ?? '');
    setSenderNumber(s.senderNumber ?? '');
    setTestMode(s.testMode);
  }, [s]);

  if (q.isLoading) return <p role="status">불러오는 중…</p>;
  if (!s)
    return (
      <Panel title="팩스(팝빌)">
        <Notice role="alert" tone="danger">
          {errorOf(q.error).message}
        </Notice>
      </Panel>
    );
  if (!s.available)
    return (
      <Panel title="팩스(팝빌)">
        <Notice>이 서버는 팩스 자동 전송을 쓰지 않습니다. 운영자에게 문의해 주세요.</Notice>
      </Panel>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await save({
        body: {
          linkId: linkId.trim(),
          ...(secretKey.trim() && { secretKey: secretKey.trim() }),
          corpNum,
          senderNumber,
          testMode,
        },
      }).unwrap();
      setSecretKey('');
      toast.show({ tone: 'success', title: '팩스 설정을 저장했습니다.' });
    } catch (err) {
      setError(errorOf(err).message);
    }
  };
  const del = async () => {
    setError(null);
    try {
      await remove().unwrap();
      setLinkId('');
      setCorpNum('');
      setSenderNumber('');
      setSecretKey('');
      setTestMode(true);
      toast.show({ tone: 'success', title: '팩스 설정을 지웠습니다.' });
    } catch (err) {
      setError(errorOf(err).message);
    }
  };
  const ready = linkId.trim() && corpNum.trim() && senderNumber.trim() && (s.configured || secretKey.trim());

  return (
    <Panel title="팩스(팝빌)">
      <p className={page.muted}>
        {personal
          ? '본인의 팝빌 연동 정보를 넣으면 청구서를 팩스로 자동 전송합니다. 요금은 본인 팝빌 계정에서 나갑니다.'
          : '조직의 팝빌 연동 정보를 넣으면 구성원 모두가 청구서를 팩스로 자동 전송합니다. 요금은 이 팝빌 계정에서 나갑니다.'}
      </p>
      <Notice role="status" tone={s.configured ? 'success' : 'info'}>
        {s.configured
          ? `사용 중${s.testMode ? '(테스트 환경)' : ''} · ${s.updatedAt ? new Date(s.updatedAt).toLocaleString('ko-KR') : ''} 저장`
          : personal
            ? '설정 안 됨 — 팩스 앱으로 보내거나 직접 보내고 결과를 기록합니다.'
            : '설정 안 됨 — 구성원은 팩스 앱으로 보내거나 직접 보내고 결과를 기록합니다.'}
      </Notice>
      <form className={page.stack} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="연동 아이디"
          required
          autoComplete="off"
          value={linkId}
          onChange={(e) => setLinkId(e.target.value)}
        />
        <TextField
          label="비밀 키"
          type="password"
          autoComplete="new-password"
          required={!s.configured}
          help={s.configured ? '바꿀 때만 입력합니다. 비워 두면 저장된 키를 그대로 씁니다.' : undefined}
          value={secretKey}
          onChange={(e) => setSecretKey(e.target.value)}
        />
        <TextField
          label="사업자번호"
          inputMode="numeric"
          required
          autoComplete="off"
          value={corpNum}
          onChange={(e) => setCorpNum(e.target.value)}
        />
        <TextField
          label="발신번호"
          inputMode="tel"
          required
          autoComplete="off"
          help="팝빌에 등록한 발신번호"
          value={senderNumber}
          onChange={(e) => setSenderNumber(e.target.value)}
        />
        <Checkbox label="테스트 환경(실제로 보내지 않음)" checked={testMode} onCheckedChange={setTestMode} />
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <div className={page.spread}>
          <Button type="submit" loading={saving} disabled={!ready}>
            확인하고 저장
          </Button>
          {s.configured ? (
            <Button type="button" variant="ghost" loading={removing} onClick={() => void del()}>
              설정 지우기
            </Button>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}
