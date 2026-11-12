import { PolicyStatus, RenewalType } from '@bozone/shared';
import type { InsurancePolicy } from '@bozone/shared';
export const INITIAL_POLICIES_BY_CUSTOMER: Record<string, InsurancePolicy[]> = {
  cust_temp_01: [
    {
      policyId: 'pol_001',
      customerId: 'cust_temp_01',
      status: PolicyStatus.ACTIVE,
      renewalType: RenewalType.NON_RENEWAL,
      productName: '현대해상 (무) 퍼펙트플러스 종합보험2105',
      startDate: '2021-05-10',
      endDate: '2061-05-10',
      paymentYears: 20,
      monthlyPremium: 118500,
      paidAmount: 6991500,
      remainingAmount: 21448500,
      riders: [
        {
          riderId: 'rid_01',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CAN_01',
          categoryGroup: '암 보장',
          riderName: '일반암 진단비(유사암 제외)',
          originalRawName: '무배당 암진단특약Ⅱ(유사암제외)',
          coverageAmount: 30000000,
          coverageDisplayText: '3,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_02',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CAN_02',
          categoryGroup: '암 보장',
          riderName: '유사암 진단비',
          originalRawName: '유사암진단특약(갑상선암/기타피부암/경계성종양)',
          coverageAmount: 10000000,
          coverageDisplayText: '1,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_03',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CVA_01',
          categoryGroup: '뇌·심장 2대 질환 보장',
          riderName: '뇌혈관질환 진단비',
          originalRawName: '(10년갱신) 뇌혈관질환진단담보',
          coverageAmount: 10000000,
          coverageDisplayText: '1,000만원',
          renewalType: RenewalType.RENEWAL,
        },
        {
          riderId: 'rid_04',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'SRG_04',
          categoryGroup: '질병·상해·종수술 및 특정 수술비',
          riderName: '질병 수술비',
          originalRawName: '(무) 질병수술보장특약',
          coverageAmount: 300000,
          coverageDisplayText: '30만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_05',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'ETC_01',
          categoryGroup: '배상책임·법률·운전자/기타 비용',
          riderName: '일상생활배상책임보험',
          originalRawName: '가족일상생활중배상책임담보(갱신형)',
          coverageAmount: 100000000,
          coverageDisplayText: '1억원',
          renewalType: RenewalType.RENEWAL,
        },
      ],
    },
    {
      policyId: 'pol_002',
      customerId: 'cust_temp_01',
      status: PolicyStatus.ACTIVE,
      renewalType: RenewalType.NON_RENEWAL,
      productName: '삼성화재 (무) 마이헬스파트너 실손및건강보험',
      startDate: '2020-08-15',
      endDate: '2060-08-15',
      paymentYears: 20,
      monthlyPremium: 64200,
      paidAmount: 4365600,
      remainingAmount: 11042400,
      riders: [
        {
          riderId: 'rid_06',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'SIL_01',
          categoryGroup: '실손의료비',
          riderName: '상해입통원의료비(급여)',
          originalRawName: '갱신형 상해급여실손의료비',
          coverageAmount: 50000000,
          coverageDisplayText: '5,000만원',
          renewalType: RenewalType.RENEWAL,
        },
        {
          riderId: 'rid_07',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'SIL_03',
          categoryGroup: '실손의료비',
          riderName: '질병입통원의료비(급여)',
          originalRawName: '갱신형 질병급여실손의료비',
          coverageAmount: 50000000,
          coverageDisplayText: '5,000만원',
          renewalType: RenewalType.RENEWAL,
        },
        {
          riderId: 'rid_08',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'HRT_02',
          categoryGroup: '뇌·심장 2대 질환 보장',
          riderName: '급성 심근경색 진단비',
          originalRawName: '무배당 급성심근경색증진단비',
          coverageAmount: 10000000,
          coverageDisplayText: '1,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_09',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'INJ_02',
          categoryGroup: '골절·화상·척추관절 및 상해 치료',
          riderName: '골절 진단비(치아파절 제외)',
          originalRawName: '골절진단비(치아파절제외)',
          coverageAmount: 300000,
          coverageDisplayText: '30만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
      ],
    },
    {
      policyId: 'pol_003',
      customerId: 'cust_temp_01',
      status: PolicyStatus.RECOMMENDED,
      renewalType: RenewalType.NON_RENEWAL,
      productName: '메리츠화재 (무) 알파Plus 2대질환·표적항암 보완플랜',
      startDate: '2025-05-01',
      endDate: '2065-05-01',
      paymentYears: 20,
      monthlyPremium: 56400,
      paidAmount: 0,
      remainingAmount: 13536000,
      riders: [
        {
          riderId: 'rid_10',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CAN_01',
          categoryGroup: '암 보장',
          riderName: '일반암 진단비(유사암 제외)',
          originalRawName: '일반암진단비(유사암제외)(비갱신)',
          coverageAmount: 20000000,
          coverageDisplayText: '2,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_11',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CAN_07',
          categoryGroup: '암 보장',
          riderName: '표적 항암 치료비',
          originalRawName: '갱신형 표적항암약물허가치료비',
          coverageAmount: 50000000,
          coverageDisplayText: '5,000만원',
          renewalType: RenewalType.RENEWAL,
        },
        {
          riderId: 'rid_12',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CVA_01',
          categoryGroup: '뇌·심장 2대 질환 보장',
          riderName: '뇌혈관질환 진단비',
          originalRawName: '뇌혈관질환진단비(비갱신)',
          coverageAmount: 10000000,
          coverageDisplayText: '1,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_13',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'HRT_01',
          categoryGroup: '뇌·심장 2대 질환 보장',
          riderName: '허혈성심장질환 진단비',
          originalRawName: '허혈성심장질환진단비(비갱신)',
          coverageAmount: 20000000,
          coverageDisplayText: '2,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_14',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'HSP_11',
          categoryGroup: '입원일당·간병인·간호간병·응급실',
          riderName: '간병인사용질병입원일당(1-180일 한도)(요양병원 제외)',
          originalRawName: '간병인사용질병입원일당(1~180일,요양병원제외)',
          coverageAmount: 150000,
          coverageDisplayText: '15만원',
          renewalType: RenewalType.RENEWAL,
        },
      ],
    },
  ],
  cust_temp_02: [
    {
      policyId: 'pol_201',
      customerId: 'cust_temp_02',
      status: PolicyStatus.ACTIVE,
      renewalType: RenewalType.NON_RENEWAL,
      productName: 'KB손해보험 (무) KB 5.10.10 플러스 건강보험',
      startDate: '2022-08-20',
      endDate: '2062-08-20',
      paymentYears: 20,
      monthlyPremium: 84500,
      paidAmount: 2873000,
      remainingAmount: 17407000,
      riders: [
        {
          riderId: 'rid_201',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CAN_01',
          categoryGroup: '암 보장',
          riderName: '일반암 진단비(유사암 제외)',
          originalRawName: '일반암진단비Ⅱ(유사암제외)',
          coverageAmount: 30000000,
          coverageDisplayText: '3,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
        {
          riderId: 'rid_202',
          isMatched: true,
          isIncludedInCalc: true,
          standardCode: 'CVA_01',
          categoryGroup: '뇌·심장 2대 질환 보장',
          riderName: '뇌혈관질환 진단비',
          originalRawName: '뇌혈관질환진단비',
          coverageAmount: 10000000,
          coverageDisplayText: '1,000만원',
          renewalType: RenewalType.NON_RENEWAL,
        },
      ],
    },
  ],
};

export interface SamplePolicyTextItem {
  id: string;
  label: string;
  sourceType: string;
  rawText: string;
}

export const SAMPLE_POLICY_TEXTS: SamplePolicyTextItem[] = [
  {
    id: 'sample_mom_2401',
    label: '샘플 1: 작업지시서 표준 포맷 ((무) 내Mom대로 보장보험2401)',
    sourceType: '보장분석 복사본 (통합암 MAX 중복방지 테스트)',
    rawText: `(무) 내Mom대로 보장보험2401
증권번호 2024-0299182
해지2024.02.23 ~ 2095.02.23
(매월납, 20년)
38140원

뇌혈관질환 진단비 | 갱신형 뇌혈관질환진단비 | 2,000만원 | 해지
허혈성심장질환 진단비 | 갱신형 허혈성심장질환진단비 | 2,000만원 | 해지
통합암 진단비 | 갱신형 통합암진단비(유사암제외)(특정소액암진단비) | 5,000만원 | 해지
통합암 진단비 | 갱신형 통합암진단비(유사암제외)(15대특정암진단비) | 5,000만원 | 해지
통합암 진단비 | 갱신형 통합암진단비(유사암제외)(전이암포함) | 5,000만원 | 해지
유사암 진단비 | 갱신형 유사암진단비(갑상선암/기타피부암) | 1,000만원 | 해지
질병 종수술비 | 무배당 질병 1~5종수술비(5종) | 500만원 | 해지
입원일당 | 갱신형 간병인사용질병입원일당(1-180일) | 15만원 | 해지
보험료납입지원 | 암진단보험료납입지원특약 | 1만9천원 | 해지`,
  },
  {
    id: 'sample_kb_multi',
    label: '샘플 2: KB손해보험 종합건강 증권 복사본 (다중 그룹)',
    sourceType: '증권번호 상단 상품명 + 수술/골절/배상',
    rawText: `KB손해보험
(무) KB 5.10.10 플러스 건강보험(세만기형)
증권번호 2023-8841290
정상 2023.04.12 ~ 2068.04.12
(매월납, 20년)
89,400원

일반상해후유장해 | 무배당 일반상해후유장해(3~100%) | 1억원 | 유지
암 진단비 | 무배당 일반암진단금Ⅱ(유사암제외) | 3,000만원 | 유지
항암치료비 | 갱신형 표적항암약물허가치료비 | 5,000만원 | 유지
암 주요치료 | 무배당 암주요치료비(연간1회한) | 2,000만원 | 유지
질병수술비 | 무배당 질병수술비(백내장 및 대장용종 제외) | 50만원 | 유지
골절진단비 | 무배당 골절진단비(치아파절제외) | 50만원 | 유지
응급실 | 무배당 응급실내원비(응급) | 5만원 | 유지
배상책임 | 가족일상생활배상책임Ⅱ | 1억원 | 유지`,
  },
  {
    id: 'sample_dental_silson',
    label: '샘플 3: 실손 + 운전자 + 치아 + 만성질환 복합 증권',
    sourceType: '그룹 4·8·9·10 데이터 갈이 테스트',
    rawText: `(무) 든든한 메디컬 플러스 통합보험2309
증권번호 2023-5510294
유지2023.09.01 ~ 2083.09.01
(매월납, 20년)
52,800원

실손의료비 | 갱신형 상해입통원의료비(급여) | 5,000만원 | 유지
실손의료비 | 갱신형 상해입통원의료비(비급여) | 5,000만원 | 유지
실손의료비 | 갱신형 질병입통원의료비(급여) | 5,000만원 | 유지
실손의료비 | 갱신형 비급여 도수·체외충격파·증식치료 | 350만원 | 유지
치매치료 | 무배당 표적치매약물허가치료비(레켐비) | 3,000만원 | 유지
운전자비용 | 자동차사고부상치료비(14급) | 50만원 | 유지
치아보장 | 무배당 치아보철치료비(임플란트) | 100만원 | 유지
치아보장 | 무배당 치아보존치료비(크라운) | 30만원 | 유지`,
  },
];
