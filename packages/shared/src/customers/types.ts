// 고객 엔진의 데이터 모양. 근거: plan/schema.md §app.customer, plan/scope-draft.md Customer 엔터티.
// 이 엔진은 평문 민감정보(주민번호 13자리·병력)를 다루지 않는다. 그 값은 브라우저에서 crypto-core 로 암호화된
// 봉투(EncBlob)로만 오가며, 엔진은 내용을 보지 않고 자리만 둔다(D-024).
import type { CUSTOMER_TYPES } from '../codes.js';

export type CustomerType = (typeof CUSTOMER_TYPES)[number];

/** 성별. schema `gender char(1) CHECK (gender IN ('M','F'))`. */
export const GENDERS = ['M', 'F'] as const;
export type Gender = (typeof GENDERS)[number];

/** 운전 구분(2026-11-26): 영업용·자가용·비운전. schema `driving_type`(0032). */
export const DRIVING_TYPES = ['commercial', 'private', 'none'] as const;
export type DrivingType = (typeof DRIVING_TYPES)[number];
export const DRIVING_TYPE_LABELS: Record<DrivingType, string> = {
  commercial: '영업용',
  private: '자가용',
  none: '비운전',
};

/** 고객이 만들어진 경로. schema `created_via`. */
export const CUSTOMER_CREATED_VIA = ['manual', 'excel', 'untact_link', 'ocr'] as const;
export type CustomerCreatedVia = (typeof CUSTOMER_CREATED_VIA)[number];

/** crypto-core 봉투. 엔진은 내용을 해석하지 않는다. */
export type EncBlob = unknown;

/** 저장된 고객 한 명(비민감 열은 평문, 민감 열은 봉투). 날짜·시각은 ISO 문자열. */
export interface Customer {
  id: string;
  tenantId: string;
  /** 등록자 = 복호화 주체. */
  ownerUserId: string;
  /** assistant 대리 입력이면 ownerUserId 와 다르다. */
  createdByUserId: string;
  customerType: CustomerType;
  name: string;
  /** 숫자만(01012345678). */
  phone: string | null;
  /** YYYY-MM-DD */
  birthDate: string | null;
  gender: Gender | null;
  rrnFront6: string | null;
  rrnBack1: string | null;
  rrnEnc: EncBlob | null;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: DrivingType | null;
  medicalNoteEnc: EncBlob | null;
  memo: string | null;
  createdVia: CustomerCreatedVia;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** 등록·수정 화면이나 엑셀 한 행에서 들어오는 값. 정리 전이라 형식이 제각각이다. */
export interface CustomerInput {
  customerType?: CustomerType | undefined;
  name: string;
  phone?: string | null | undefined;
  birthDate?: string | null | undefined;
  gender?: Gender | null | undefined;
  rrnFront6?: string | null | undefined;
  rrnBack1?: string | null | undefined;
  jobCode?: string | null | undefined;
  jobText?: string | null | undefined;
  workplaceName?: string | null | undefined;
  homeAddress?: string | null | undefined;
  homeAddressDetail?: string | null | undefined;
  officeAddress?: string | null | undefined;
  officeAddressDetail?: string | null | undefined;
  isDriver?: boolean | null | undefined;
  /** 주면 isDriver 는 이 값으로 정해진다(none 이면 false, 그 밖이면 true). */
  drivingType?: DrivingType | null | undefined;
  memo?: string | null | undefined;
}

/** 검증·정리를 마친 입력. 저장 계층이 그대로 쓴다. */
export interface CustomerFields {
  customerType: CustomerType;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: Gender | null;
  rrnFront6: string | null;
  rrnBack1: string | null;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  drivingType: DrivingType | null;
  memo: string | null;
}

/** 필드 하나의 검증 오류. message 는 화면에 그대로 보여 줄 한글이다. */
export interface CustomerFieldError {
  field: keyof CustomerInput;
  message: string;
}
