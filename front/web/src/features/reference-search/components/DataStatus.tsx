import { useState } from 'react';
import page from '@inzent/ui/styles/page.module.css';
import { useGetReferenceStatusQuery } from '../api';
import { dataStatusText, NOT_READY_TEXT, type DatasetName } from '../model/search';

const STATUS_POLL_MS = 30_000;

/** 검색 자료 기준(원본 기준월·일) 또는 아직 넣지 않았다는 안내 한 줄 */
export function DataStatus({ datasets }: { datasets: readonly DatasetName[] }) {
  const [waiting, setWaiting] = useState(false);
  // 자료가 아직 없다고 보이는 동안에는 가끔 다시 물어, 자료가 들어온 뒤(검색 재시도 성공 등) 안내가 남지 않게 한다
  const { data } = useGetReferenceStatusQuery(undefined, {
    pollingInterval: waiting ? STATUS_POLL_MS : 0,
    skipPollingIfUnfocused: true,
  });
  const text = data ? dataStatusText(data.items, datasets) : null;
  const notReady = text === NOT_READY_TEXT;
  if (notReady !== waiting) setWaiting(notReady);
  return text ? <p className={page.note}>{text}</p> : null;
}
