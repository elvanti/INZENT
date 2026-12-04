// 고객 화면 타입. 서버 응답·요청 모양은 생성 타입(platform/api/generated.ts)에서 가져온다(수기 타입 금지).
import type {
  AddRelationApiArg,
  CustomerConsentsApiResponse,
  GetCustomerApiResponse,
  ListConsentDocumentsApiResponse,
  ListCustomersApiResponse,
  ListPoliciesApiResponse,
  ListRelationsApiResponse,
} from '../../../platform/api/generated';

export type CustomerDetail = GetCustomerApiResponse;
export type CustomerListItem = ListCustomersApiResponse['items'][number];
export type Policy = ListPoliciesApiResponse['items'][number];
export type Relation = ListRelationsApiResponse['items'][number];
export type RelationCode = AddRelationApiArg['body']['relationCode'];
export type ConsentStatus = CustomerConsentsApiResponse['statuses'][number];
export type ConsentDocument = ListConsentDocumentsApiResponse['items'][number];
/** 서버 검증과 같은 입력 모양(@inzent/shared CustomerInput). 주민번호는 앞 6자리 + 뒷자리 첫 숫자만(평문 열) */
export type CustomerFields = {
  name: string;
  phone?: string | null;
  birthDate?: string | null;
  gender?: 'M' | 'F' | null;
  rrnFront6?: string | null;
  rrnBack1?: string | null;
  jobText?: string | null;
  workplaceName?: string | null;
  homeAddress?: string | null;
  homeAddressDetail?: string | null;
  isDriver?: boolean | null;
  /** 운전 구분(영업용·자가용·비운전). 보내면 운전 여부는 서버가 이 값으로 정한다 */
  drivingType?: 'commercial' | 'private' | 'none' | null;
  memo?: string | null;
};
