// 미청구 보험금 찾기의 유일한 공개 면. 사건 만들기·평가·대조 같은 내부 단계는 내보내지 않는다.
export type * from './domain/types.js';
export type { DiagnosisGroup, DiagnosisGroupId, RiderRule, RuleValue } from './domain/rules.js';
export {
  DIAGNOSIS_GROUPS,
  UNCLAIMED_COMMON,
  inferSilsonGeneration,
  isInjuryKcd,
  kcdInGroup,
  ruleFor,
} from './domain/rules.js';
export { findUnclaimed } from './domain/find.js';
export { decisionKeysOf } from './domain/evaluate.js';
export { normalizeInsurerName } from './domain/match-paid.js';
export type * from './application/ports.js';
export { findUnclaimedForCustomer } from './application/find-unclaimed-for-customer.js';
export { fromHira, hiraPdfSource } from './adapters/hira-pdf.js';
export { codefHiraHistory, fromCodefHira } from './adapters/codef-hira.js';
export type { CodefHiraData } from './adapters/codef-hira.js';
export { fromCodefCredit4u, lacksSilsonPeriods, tidyPolicies } from './adapters/codef-credit4u.js';
export type { CodefCredit4uData } from './adapters/codef-credit4u.js';
export { contractsToCoveragePolicies, fromCodefContracts, isActiveStatus } from './adapters/codef-contracts.js';
export type {
  CarContract,
  CoverageStatistic,
  InsuranceContract,
  InsuranceContractRider,
} from './adapters/codef-contracts.js';
export {
  damoaFeeOptions,
  damoaStartDate,
  fromDamoaCarInfo,
  fromDamoaCars,
  fromDamoaFee,
} from './adapters/codef-damoa.js';
export type { DamoaCar, DamoaCoverage, DamoaQuote } from './adapters/codef-damoa.js';
