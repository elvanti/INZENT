// 서명 링크 보내기(D-053 T2-6, FN-066): 카카오톡·문자·복사. 링크(토큰 포함)는 props 로만 받아 렌더하고 로그·store 에 남기지 않는다.
// sign 쪽 코드는 import 하지 않는다(R39b 격리).
import { useEffect } from 'react';
import { LinkShare } from '@inzent/ui';
import { preloadKakao, shareLinkToKakao } from '../../../platform/kakao';

/** 카카오톡·문자로 보낼 안내문. 고객 이름·보험사 등은 넣지 않는다(메신저·통신사 서버에 남는다) */
export const signingLinkMessage = (link: string) =>
  `[보험금 청구 서명 요청]\n담당 설계사가 보낸 청구서 서명 링크입니다. 링크를 눌러 생년월일로 본인 확인 뒤 서명해 주세요. 72시간 동안 쓸 수 있습니다.\n${link}`;

export function SigningLinkShare({ link, phone }: { link: string; phone?: string | null }) {
  useEffect(preloadKakao, []);
  return (
    <LinkShare
      link={link}
      message={signingLinkMessage(link)}
      title="청구서 서명 요청"
      phone={phone}
      sendKakao={() =>
        shareLinkToKakao({
          link,
          title: '보험금 청구서 서명 요청',
          description:
            '담당 설계사가 보낸 서명 링크입니다. 눌러서 생년월일로 본인 확인 뒤 서명해 주세요. 72시간 동안 쓸 수 있습니다.',
        })
      }
    />
  );
}
