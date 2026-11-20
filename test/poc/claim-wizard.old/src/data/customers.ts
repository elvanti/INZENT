// 샘플 고객. 모두 지어낸 값이다(주민등록번호·계좌 포함). 실제 고객 정보를 여기에 넣지 않는다.
export interface RegisteredAccount {
  bankCode: string;
  accountNumber: string;
  holderName: string;
}

export interface SavedCustomer {
  id: string;
  name: string;
  rrn: string;
  phone: string;
  memo?: string;
  registeredAccount: RegisteredAccount;
  preferredInsurerIds: string[];
}

export const DEFAULT_CUSTOMER: SavedCustomer = {
  id: 'cust_1',
  name: '김보존',
  rrn: '900815-1234567',
  phone: '010-2345-6789',
  memo: '실손·종합보험 가입 (삼성화재, KB손보)',
  registeredAccount: { bankCode: '004', accountNumber: '123401-04-567890', holderName: '김보존' },
  preferredInsurerIds: ['samsung_fire', 'kb_ins'],
};

export const SAMPLE_CUSTOMERS: SavedCustomer[] = [
  DEFAULT_CUSTOMER,
  {
    id: 'cust_2',
    name: '이서연',
    rrn: '880402-2345678',
    phone: '010-8765-4321',
    memo: '현대해상 실손 / NH농협손보 가입',
    registeredAccount: { bankCode: '088', accountNumber: '110-412-998877', holderName: '이서연' },
    preferredInsurerIds: ['hyundai_marine', 'nh_fire'],
  },
  {
    id: 'cust_3',
    name: '박민준',
    rrn: '791123-1456789',
    phone: '010-5511-2288',
    memo: 'DB손해보험 · 한화생명 정액담보',
    registeredAccount: { bankCode: '020', accountNumber: '1002-741-334455', holderName: '박민준' },
    preferredInsurerIds: ['db_ins'],
  },
  {
    id: 'cust_4',
    name: '최하은',
    rrn: '950219-2567890',
    phone: '010-3399-7744',
    memo: '메리츠화재 펫퍼민트 · 실손',
    registeredAccount: { bankCode: '090', accountNumber: '3333-09-8877665', holderName: '최하은' },
    preferredInsurerIds: ['meritz_fire'],
  },
  {
    // 미성년 예시: 주민등록번호로 미성년을 판정해 친권자 확인·서명 흐름이 열린다.
    id: 'cust_5',
    name: '김하준',
    rrn: '150310-3234567',
    phone: '010-2345-6789',
    memo: '미성년 자녀 예시 (친권자 서명 필요)',
    registeredAccount: { bankCode: '004', accountNumber: '123401-04-567890', holderName: '김보존' },
    preferredInsurerIds: ['hyundai_marine'],
  },
];
