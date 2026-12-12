import page from '@inzent/ui/styles/page.module.css';
import { useGetReferenceStatusQuery } from '../api';
import { dataStatusText, type DatasetName } from '../model/search';

/** 검색 자료 기준일(서버가 받아 둔 공공데이터) 또는 받는 중·실패 안내 한 줄 */
export function DataStatus({ datasets }: { datasets: readonly DatasetName[] }) {
  const { data } = useGetReferenceStatusQuery();
  const text = data ? dataStatusText(data.items, datasets) : null;
  return text ? <p className={page.note}>{text}</p> : null;
}
