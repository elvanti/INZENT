/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API 서버 base URL. 없으면 같은 오리진('') 기준. */
  readonly VITE_API_BASE_URL?: string;
}
