// 브라우저 전용: 내 위치(내 주변 병원·약국 찾기). 모바일 포팅 때 이 파일만 바꾼다.

export type LatLng = { lat: number; lng: number };

/** 위치를 못 얻은 까닭(화면 문구는 model 이 정한다) */
export type LocateFailure = 'unsupported' | 'denied' | 'unavailable';

/**
 * 현재 위치. 소수 넷째 자리(약 10m)로 줄여서 돌려준다: 기관 찾기에는 이 정도면 충분하고, 서버·업체로 보내는 값을 덜 정밀하게.
 * 정밀 위치(GPS)는 요구하지 않는다(실내·PC 에서 느리다).
 */
export function currentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject: (f: LocateFailure) => void) => {
    if (!('geolocation' in navigator)) return reject('unsupported');
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: Math.round(p.coords.latitude * 1e4) / 1e4,
          lng: Math.round(p.coords.longitude * 1e4) / 1e4,
        }),
      (e) => reject(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}
