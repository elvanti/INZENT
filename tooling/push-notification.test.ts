import { afterEach, expect, it, vi } from 'vitest';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it('알림을 눌러도 작성 중인 청구 탭을 일정으로 이동시키지 않는다', async () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const origin = 'https://local.example.test';
  const navigate = vi.fn(async () => {}),
    openWindow = vi.fn(async () => {});
  const editor = { url: origin + '/claims/new', focus: vi.fn(async () => {}), navigate };
  vi.stubGlobal('self', {
    location: { origin },
    addEventListener: (name: string, handle: (event: unknown) => void) => handlers.set(name, handle),
    clients: { matchAll: async () => [editor], openWindow },
  });
  await import('../front/web/public/push-sw.js');
  let task: Promise<unknown> | undefined;
  handlers.get('notificationclick')!({
    notification: { close: () => {}, data: { url: '/my?tab=schedule' } },
    waitUntil: (p: Promise<unknown>) => {
      task = p;
    },
  });
  await task;
  expect(openWindow).toHaveBeenCalledWith(origin + '/my?tab=schedule');
  expect(navigate).not.toHaveBeenCalled();
});
