// 생성 파일: tokens.json 에서 `pnpm tokens:build` 로 생성. 직접 수정 금지.
// 참조가 풀린 값. px/ms 단위는 숫자로 변환(RN 재사용 가능).
export const tokens = {
  "color": {
    "primitive": {
      "white": "#FFFFFF",
      "scrim": "rgba(11, 18, 32, 0.5)",
      "slate": {
        "50": "#F8FAFC",
        "100": "#F1F5F9",
        "200": "#E2E8F0",
        "300": "#CBD5E1",
        "400": "#94A3B8",
        "500": "#64748B",
        "600": "#475569",
        "700": "#334155",
        "900": "#0F172A"
      },
      "night": {
        "800": "#1B263D",
        "900": "#131C31",
        "950": "#0B1220"
      },
      "blue": {
        "50": "#EFF6FF",
        "200": "#BFDBFE",
        "300": "#93C5FD",
        "400": "#60A5FA",
        "700": "#1D4ED8",
        "800": "#1E40AF",
        "900": "#1E3A8A",
        "950": "#172554"
      },
      "green": {
        "50": "#F0FDF4",
        "400": "#4ADE80",
        "700": "#15803D",
        "800": "#166534",
        "950": "#0F2A1D"
      },
      "amber": {
        "50": "#FFFBEB",
        "400": "#FBBF24",
        "500": "#F59E0B",
        "900": "#78350F",
        "950": "#2B2108"
      },
      "red": {
        "50": "#FEF2F2",
        "400": "#F87171",
        "700": "#B91C1C",
        "800": "#991B1B",
        "950": "#301517"
      },
      "sky": {
        "50": "#F0F9FF",
        "400": "#38BDF8",
        "700": "#0369A1",
        "800": "#075985",
        "950": "#0C2438"
      }
    },
    "light": {
      "primary": "#1D4ED8",
      "primaryHover": "#1E40AF",
      "primaryActive": "#1E3A8A",
      "primarySubtle": "#EFF6FF",
      "onPrimary": "#FFFFFF",
      "onPrimarySubtle": "#1E40AF",
      "bgCanvas": "#F8FAFC",
      "surface": "#FFFFFF",
      "surfaceMuted": "#F1F5F9",
      "surfaceOverlay": "#FFFFFF",
      "surfaceScrim": "rgba(11, 18, 32, 0.5)",
      "textPrimary": "#0F172A",
      "textSecondary": "#475569",
      "textMuted": "#64748B",
      "textLink": "#1D4ED8",
      "textInverse": "#FFFFFF",
      "textDisabled": "#94A3B8",
      "textDanger": "#991B1B",
      "textPlaceholder": "#475569",
      "borderSubtle": "#E2E8F0",
      "borderControl": "#64748B",
      "borderError": "#B91C1C",
      "focusRing": "#1D4ED8",
      "successSolid": "#15803D",
      "successOnSolid": "#FFFFFF",
      "successSubtle": "#F0FDF4",
      "successOnSubtle": "#166534",
      "warningSolid": "#F59E0B",
      "warningOnSolid": "#0F172A",
      "warningSubtle": "#FFFBEB",
      "warningOnSubtle": "#78350F",
      "dangerSolid": "#B91C1C",
      "dangerOnSolid": "#FFFFFF",
      "dangerSubtle": "#FEF2F2",
      "dangerOnSubtle": "#991B1B",
      "infoSolid": "#0369A1",
      "infoOnSolid": "#FFFFFF",
      "infoSubtle": "#F0F9FF",
      "infoOnSubtle": "#075985"
    },
    "dark": {
      "primary": "#60A5FA",
      "primaryHover": "#93C5FD",
      "primaryActive": "#BFDBFE",
      "primarySubtle": "#172554",
      "onPrimary": "#0B1220",
      "onPrimarySubtle": "#BFDBFE",
      "bgCanvas": "#0B1220",
      "surface": "#131C31",
      "surfaceMuted": "#1B263D",
      "surfaceOverlay": "#1B263D",
      "surfaceScrim": "rgba(11, 18, 32, 0.5)",
      "textPrimary": "#F1F5F9",
      "textSecondary": "#CBD5E1",
      "textMuted": "#94A3B8",
      "textLink": "#60A5FA",
      "textInverse": "#0B1220",
      "textDisabled": "#475569",
      "textDanger": "#F87171",
      "textPlaceholder": "#94A3B8",
      "borderSubtle": "#334155",
      "borderControl": "#64748B",
      "borderError": "#F87171",
      "focusRing": "#93C5FD",
      "successSolid": "#4ADE80",
      "successOnSolid": "#0B1220",
      "successSubtle": "#0F2A1D",
      "successOnSubtle": "#4ADE80",
      "warningSolid": "#FBBF24",
      "warningOnSolid": "#0B1220",
      "warningSubtle": "#2B2108",
      "warningOnSubtle": "#FBBF24",
      "dangerSolid": "#F87171",
      "dangerOnSolid": "#0B1220",
      "dangerSubtle": "#301517",
      "dangerOnSubtle": "#F87171",
      "infoSolid": "#38BDF8",
      "infoOnSolid": "#0B1220",
      "infoSubtle": "#0C2438",
      "infoOnSubtle": "#38BDF8"
    }
  },
  "space": {
    "0": 0,
    "1": 4,
    "2": 8,
    "3": 12,
    "4": 16,
    "5": 20,
    "6": 24,
    "8": 32,
    "10": 40,
    "12": 48
  },
  "radius": {
    "sm": 6,
    "md": 10,
    "lg": 14,
    "xl": 20,
    "full": 9999
  },
  "size": {
    "tapMin": 44,
    "controlSm": 36,
    "controlMd": 44,
    "controlLg": 52,
    "contentMax": 720
  },
  "borderWidth": {
    "thin": 1,
    "thick": 2
  },
  "focus": {
    "ringWidth": 2,
    "ringOffset": 2
  },
  "font": {
    "family": {
      "sans": [
        "Pretendard Variable",
        "Pretendard",
        "-apple-system",
        "BlinkMacSystemFont",
        "Apple SD Gothic Neo",
        "Noto Sans KR",
        "system-ui",
        "sans-serif"
      ],
      "mono": [
        "ui-monospace",
        "SFMono-Regular",
        "Menlo",
        "monospace"
      ]
    },
    "weight": {
      "regular": 400,
      "medium": 500,
      "semibold": 600,
      "bold": 700
    },
    "caption": {
      "fontSize": 12,
      "lineHeight": 16,
      "fontWeight": 500
    },
    "bodySm": {
      "fontSize": 14,
      "lineHeight": 20,
      "fontWeight": 400
    },
    "bodyMd": {
      "fontSize": 16,
      "lineHeight": 24,
      "fontWeight": 400
    },
    "labelMd": {
      "fontSize": 14,
      "lineHeight": 20,
      "fontWeight": 600
    },
    "labelLg": {
      "fontSize": 16,
      "lineHeight": 24,
      "fontWeight": 600
    },
    "titleSm": {
      "fontSize": 18,
      "lineHeight": 26,
      "fontWeight": 600
    },
    "titleMd": {
      "fontSize": 20,
      "lineHeight": 28,
      "fontWeight": 700
    },
    "headline": {
      "fontSize": 24,
      "lineHeight": 32,
      "fontWeight": 700
    },
    "input": {
      "fontSize": 16,
      "lineHeight": 24,
      "fontWeight": 400
    }
  },
  "shadow": {
    "sm": {
      "offsetX": 0,
      "offsetY": 1,
      "blur": 2,
      "spread": 0,
      "color": "rgba(15, 23, 42, 0.08)"
    },
    "md": {
      "offsetX": 0,
      "offsetY": 4,
      "blur": 12,
      "spread": 0,
      "color": "rgba(15, 23, 42, 0.12)"
    },
    "lg": {
      "offsetX": 0,
      "offsetY": 12,
      "blur": 32,
      "spread": 0,
      "color": "rgba(15, 23, 42, 0.18)"
    }
  },
  "duration": {
    "fast": 120,
    "base": 200,
    "slow": 320
  },
  "easing": {
    "standard": [
      0.2,
      0,
      0,
      1
    ],
    "decelerate": [
      0,
      0,
      0,
      1
    ]
  },
  "zIndex": {
    "base": 0,
    "sticky": 100,
    "overlay": 200,
    "dialog": 300,
    "popover": 400,
    "toast": 500
  },
  "breakpoint": {
    "sm": 480,
    "md": 768,
    "lg": 1024
  }
} as const;

export type Tokens = typeof tokens;
export type ThemeMode = 'light' | 'dark';
