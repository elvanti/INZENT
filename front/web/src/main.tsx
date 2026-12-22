import './csp-init';

// 같은 코드에서 v1(루트 /)·v2(/uiv2/, vite --mode uiv2) 두 화면을 빌드한다. MODE 는 빌드 때 상수로 바뀌어
// 이 빌드가 아닌 쪽 import 는 번들에서 빠진다(v1 화면 CSS·부품이 v2 에 들어가지 않는다).
if (import.meta.env.MODE === 'uiv2') void import('./uiv2/start');
else void import('./app/start');
