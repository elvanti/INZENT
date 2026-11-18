// 가상 데이터. 실제 사람·번호가 아니다. 화면 점검이 흔들리지 않도록 '지금'을 고정한다.
import type { MessageRecipient, MessageSender, MessageTemplate } from '@bozone/shared';

export const NOW = '2026-11-17T14:00';
export const OPT_OUT_NUMBER = '0801234567';

export const sender: MessageSender = { plannerName: '한설계', plannerPhone: '01055556666', senderName: '바른지사 한설계' };

// prettier-ignore
export const recipients: MessageRecipient[] = [
  { id: 'r1', customerId: 'cu01', name: '김민준', phone: '010-2000-1001', adConsent: true, nightAdConsent: true, fields: { 생일: '11월 24일', 만기일: '12월 5일', 보험사: '삼성' } },
  { id: 'r2', customerId: 'cu02', name: '이서연', phone: '01020002002', speech: 'casual', adConsent: true },
  { id: 'r3', customerId: 'cu03', name: '박지호', phone: '010-2000-3003', honorific: '박 사장님', adConsent: false, fields: { 만기일: '12월 15일', 보험사: 'DB' } },
  { id: 'r4', customerId: 'cu04', name: '최하은', phone: '01020004004', adConsent: true, optedOut: true },
  { id: 'r5', customerId: 'cu05', name: '정우진', phone: '010-2000-5005', adConsent: true, fields: { 만기일: '12월 15일', 보험사: 'KB' } },
  { id: 'r6', customerId: 'cu06', name: '윤지아', phone: '02-1234-5678', adConsent: true },
  { id: 'r7', customerId: 'cu07', name: '강도윤', phone: '010 2000 1001', adConsent: true },
  { id: 'r8', customerId: 'cu08', name: '조수아', phone: '01020008008', speech: 'casual', adConsent: true },
  { id: 'r9', customerId: 'cu10', name: '한유나', phone: '010-2001-0010', honorific: '유나 어머님', adConsent: true },
];

export interface Preset {
  key: string;
  label: string;
  isAd: boolean;
  template: MessageTemplate;
}

export const presets: Preset[] = [
  {
    key: 'birthday',
    label: '생일 축하',
    isAd: false,
    template: {
      polite: '{호칭}, 생일 진심으로 축하드립니다. 건강하고 행복한 한 해 보내세요. - {설계사} 드림',
      casual: '{이름}아 생일 축하해! 좋은 하루 보내~ - {설계사}',
    },
  },
  {
    key: 'maturity',
    label: '만기 안내',
    isAd: false,
    template: {
      polite: '{호칭}, {보험사} 보험 만기가 {만기일}입니다. 갱신·비교 상담이 필요하시면 편하게 연락 주세요. {설계사} {연락처}',
      title: '보험 만기 안내',
    },
  },
  {
    key: 'yearend',
    label: '연말 인사·보장 점검 안내(광고)',
    isAd: true,
    template: {
      polite: '{호칭}, 올 한 해 감사했습니다. 연말을 맞아 무료 보장 점검을 해 드리고 있어요. 원하시면 답장 주세요.',
      casual: '{이름}아 올 한 해 고마웠어! 연말 보장 점검 무료로 해 줄게, 원하면 답장 줘.',
    },
  },
];
