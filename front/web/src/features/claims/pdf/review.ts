/** 화면에서 확인할 수 있는 양식 이름·행 번호만 넘긴다. PDF와 실제 입력 내용은 생성 함수 안에 둔다. */
export class SupplementRequired extends Error {
  constructor(
    readonly key: string,
    readonly notices: string[],
  ) {
    super('원본에 표시할 수 없는 항목이 있습니다. 별지를 추가할지 확인해 주세요.');
  }
}
export class SignaturesMissing extends Error {
  constructor() {
    super('필수 당사자 서명을 확인할 수 없습니다. 작성 중으로 돌아가 당사자를 확인하고 다시 서명해 주세요.');
  }
}
