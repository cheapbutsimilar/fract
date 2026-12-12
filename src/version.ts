/** 빌드 시 vite define 으로 주입되는 앱 버전 — 핸드셰이크·콘솔 표기에 쓴다 */
export const APP_VERSION = typeof __FRACT_VERSION__ === 'string' ? __FRACT_VERSION__ : 'dev';
