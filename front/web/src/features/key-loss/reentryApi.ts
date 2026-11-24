// 재입력 표시(FN-057) 조회. 새 값을 저장하는 mutation(고객·청구 feature)이 'Reentry' 태그를 무효화한다(대상 id 또는 LIST).
import { generatedApi } from '../../platform/api/generated';

export const { useListSensitiveReentriesQuery } = generatedApi.enhanceEndpoints({
  addTagTypes: ['Reentry'],
  endpoints: {
    listSensitiveReentries: {
      providesTags: (_r, _e, a) => [
        { type: 'Reentry', id: a.entityId },
        { type: 'Reentry', id: 'LIST' },
      ],
    },
  },
});

/** 파일을 다시 올려야 하는 자리(계약·동의 기록·청구 첨부) id. 조회가 실패하면 빈 집합 */
export function useReentryRefs(entityType: 'customer' | 'claim', entityId: string, field: string): ReadonlySet<string> {
  const { currentData } = useListSensitiveReentriesQuery({ entityType, entityId });
  return new Set((currentData?.items ?? []).flatMap((i) => (i.field === field && i.refId ? [i.refId] : [])));
}
