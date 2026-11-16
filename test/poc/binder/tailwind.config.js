/** @type {import('tailwindcss').Config} */
export default {
  // 페이지 HTML 은 엔진(shared)이 만들므로 엔진 소스도 훑는다.
  content: ['./index.html', './src/**/*.ts', '../../../packages/shared/src/binder/**/*.ts'],
  theme: { extend: {} },
  plugins: [],
};
