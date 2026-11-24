// 재입력 표시(FN-057) 조회. 새 값을 저장하는 mutation(고객·청구 feature)이 'Reentry' 태그를 무효화한다.
import { generatedApi } from '../../platform/api/generated';

export const { useListSensitiveReentriesQuery } = generatedApi.enhanceEndpoints({
  addTagTypes: ['Reentry'],
  endpoints: {
    listSensitiveReentries: { providesTags: (_r, _e, a) => [{ type: 'Reentry', id: a.entityId }] },
  },
});
