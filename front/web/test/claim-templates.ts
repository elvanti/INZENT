import { latestTemplateOf } from '../src/features/claims';

/** 새 청구를 여는 화면의 서버 게시본. 기존 청구에 고정된 버전은 각 상세 응답에서 정한다. */
export const templatesRoute = {
  'GET /v1/claim-templates': (): [number, unknown] => [
    200,
    {
      items: ['non_life', 'life', 'dental'].map((line) => {
        const schema = latestTemplateOf(line)!.template;
        return { line, version: schema.version, schema };
      }),
    },
  ],
};
