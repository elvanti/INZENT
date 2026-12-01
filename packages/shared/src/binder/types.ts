/** 증권 바인더 속지: 템플릿 8종 × 페이지 26종. 페이지는 type 으로 갈라지는 순수 데이터다. */

export interface BinderTheme {
  outer: string;
  primary: string;
  primarySoft: string;
  secondary: string;
  secondarySoft: string;
  dark: string;
}

/** [이름, 번호] 같은 짧은 행은 튜플로 둔다(원본 데이터 모양 그대로). */
export type Pair = readonly [string, string];

export type BinderPage =
  | { type: 'cover_cert'; title: string; subtitle1: string; subtitle2: string }
  | {
      type: 'claim_docs';
      title: string;
      box1Title: string;
      box1Items: readonly string[];
      box2Title: string;
      box2Items: readonly string[];
    }
  | { type: 'call_centers'; title: string }
  | { type: 'doctors_list'; title: string; leftKey: DoctorTableKey; rightKey: DoctorTableKey }
  | {
      type: 'promise';
      title: string;
      p1Title: string;
      p1Lines: readonly string[];
      p2Title: string;
      p2Lines: readonly string[];
      p3Title: string;
      p3Lines: readonly string[];
      barText: string;
      bottomLabels: readonly string[];
    }
  | { type: 'expert_intro'; title: string; cards: readonly (readonly [string, string, string])[] }
  | { type: 'closing'; title: string; messageLines: readonly string[] }
  | {
      type: 'medical_dept_guide';
      title: string;
      subtitle: string;
      depts: readonly { name: string; color: string; items: readonly string[] }[];
    }
  | {
      type: 'emergency_numbers';
      title: string;
      subtitle: string;
      groups: readonly { name: string; color: string; list: readonly Pair[] }[];
    }
  | { type: 'warning_lights'; title: string; badgeText: string; badgeColor: string; lights: readonly Pair[] }
  | { type: 'accident_steps'; title: string; subtitle: string; steps: readonly (readonly [string, string, string])[] }
  | {
      type: 'fire_safety_guide';
      title: string;
      subtitle: string;
      facilities: readonly { name: string; color: string; steps: readonly string[] }[];
    }
  | {
      type: 'multitap_safety';
      title: string;
      subtitle: string;
      specTitle: string;
      specDesc: string;
      appliances: readonly (readonly [string, string, string, string])[];
    }
  | { type: 'homecare_types'; title: string; subtitle: string; items: readonly Pair[] }
  | { type: 'facility_and_steps'; title: string; subtitle: string; facilities: readonly Pair[]; steps: readonly Pair[] }
  | {
      type: 'welfare_equipment';
      title: string;
      subtitle: string;
      rows: readonly (readonly [string, string, string, string, string, string])[];
    }
  | { type: 'vaccine_schedule'; title: string; subtitle: string; stages: readonly Pair[] }
  | { type: 'baby_growth'; title: string; subtitle: string; months: readonly (readonly [string, readonly string[]])[] }
  | {
      type: 'infectious_calendar';
      title: string;
      subtitle: string;
      diseases: readonly (readonly [string, string, string])[];
    }
  | {
      type: 'dental_treatments';
      title: string;
      subtitle: string;
      conservative: readonly Pair[];
      prosthetic: readonly Pair[];
    }
  | { type: 'brushing_guide'; title: string; subtitle: string; steps: readonly Pair[] }
  | {
      type: 'nhis_dental_benefits';
      title: string;
      subtitle: string;
      benefits: readonly (readonly [string, string, readonly string[]])[];
    }
  | { type: 'pet_profile_card'; title: string; subtitle: string; fields: readonly string[] }
  | {
      type: 'pet_age_table';
      title: string;
      subtitle: string;
      animal: 'dog' | 'cat';
      headers: readonly string[];
      rows: readonly (readonly string[])[];
    };

export type BinderPageType = BinderPage['type'];

export interface BinderTemplate {
  name: string;
  /** 속지 고르기 목록의 부제(예: "명의리스트 9p"). */
  summary: string;
  theme: BinderTheme;
  pages: readonly BinderPage[];
}

export type DoctorTableKey = 'p5_left' | 'p5_right' | 'p6_left' | 'p6_right' | 'p7_left' | 'p7_right';
/** [분야, 이름, 병원] */
export type DoctorRow = readonly [string, string, string];
