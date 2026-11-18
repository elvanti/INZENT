import './styles.css';
import {
  BINDER_CSS,
  BINDER_TEMPLATES,
  BINDER_TEMPLATE_KEYS,
  binderThemeStyle,
  parseBinderState,
  renderBinder,
  selectTemplate,
  togglePageExcluded,
  type BinderAssets,
  type BinderState,
  type BinderTemplateKey,
} from '@bozone/shared';

// 사진은 `npm run images -- <원본.html>` 로 src/img 에 뽑는다. 없으면 사진 자리 없이 그린다.
const imgs = import.meta.glob<string>('./img/*.jpg', { eager: true, query: '?url', import: 'default' });
const img = (name: string) => imgs[`./img/${name}.jpg`];
const assets: BinderAssets = {
  cover: img('cover'),
  doctor: img('doctor'),
  expertCards: [img('card1'), img('card2'), img('card3'), img('card4')].filter((v): v is string => !!v),
};

const STORAGE_KEY = 'bozone_binder_v1';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const pagesEl = $('#pages');
const toastEl = $('#toast');

const style = document.createElement('style');
style.textContent = BINDER_CSS;
document.head.append(style);

let state: BinderState = parseBinderState(readStorage());

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    toast('브라우저에 저장하지 못했습니다(사진이 너무 크거나 저장소가 꺼져 있음). 인쇄는 그대로 됩니다.');
  }
}

function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout((toast as { t?: number }).t);
  (toast as { t?: number }).t = window.setTimeout(() => (toastEl.hidden = true), 2400);
}

function render() {
  pagesEl.setAttribute('style', binderThemeStyle(state));
  pagesEl.innerHTML = renderBinder(state, { assets });
  const tpl = BINDER_TEMPLATES[state.template];
  $('#tplCurrentLabel').textContent = `${BINDER_TEMPLATE_KEYS.indexOf(state.template) + 1}. ${tpl.name}`;
  document.querySelectorAll<HTMLButtonElement>('[data-template]').forEach((b) => b.classList.toggle('is-active', b.dataset.template === state.template));
  fitPagesToScreen();
}

// ---- 속지 고르기
const tplGrid = $('#tplGrid');
tplGrid.innerHTML = BINDER_TEMPLATE_KEYS.map((key, i) => {
  const t = BINDER_TEMPLATES[key];
  return `<button type="button" class="tpl-btn" data-template="${key}"><span class="tpl-num">${i + 1}</span><span class="tpl-txt"><b>${t.name}</b><small>${t.summary}</small></span></button>`;
}).join('');
const tplToggle = $('#tplToggle');
const tplPanel = $('#tplPanel');
const setTplOpen = (open: boolean) => {
  tplPanel.hidden = !open;
  tplToggle.setAttribute('aria-expanded', String(open));
};
tplToggle.addEventListener('click', () => setTplOpen(tplPanel.hidden === true));
document.addEventListener('keydown', (e) => e.key === 'Escape' && setTplOpen(false));
tplGrid.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-template]');
  if (!btn) return;
  state = selectTemplate(state, btn.dataset.template as BinderTemplateKey);
  setTplOpen(false);
  render();
  save();
  toast(`'${BINDER_TEMPLATES[state.template].name}' 구성으로 전환되었습니다.`);
});

// ---- 입력칸 → 페이지(다시 그리지 않고 글자만 바꾼다)
type Field = 'customerName' | 'plannerName' | 'companyName' | 'phone' | 'faxOrEmail';
document.querySelectorAll<HTMLInputElement>('[data-field]').forEach((input) => {
  const key = input.dataset.field as Field;
  input.value = state[key];
  input.addEventListener('input', () => {
    state = { ...state, [key]: input.value };
    pagesEl.querySelectorAll(`[data-sync="${key}"]`).forEach((el) => (el.textContent = input.value));
    save();
  });
});

// ---- 페이지 안: 인쇄 제외, 펫 사진
pagesEl.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const ex = t.closest<HTMLElement>('[data-toggle-exclude]');
  if (ex) {
    state = togglePageExcluded(state, Number(ex.dataset.toggleExclude));
    render();
    save();
    return;
  }
  if (t.closest('[data-img-slot="pet_profile_photo"]')) {
    photoInput.value = '';
    photoInput.click();
  }
});

// 펫 정보 카드: 이름 칸은 한 줄, 붙여넣기는 글자만
pagesEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.target as HTMLElement).hasAttribute('data-pet-field')) e.preventDefault();
});
pagesEl.addEventListener('paste', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('.pet-edit');
  if (!t) return;
  e.preventDefault();
  let text = e.clipboardData?.getData('text') ?? '';
  if (t.hasAttribute('data-pet-field')) text = text.replace(/\s*\n\s*/g, ' ');
  document.execCommand('insertText', false, text);
});
pagesEl.addEventListener('input', (e) => {
  const t = e.target as HTMLElement;
  const field = t.dataset.petField ?? (t.hasAttribute('data-pet-memo') ? 'memo' : null);
  if (!field) return;
  const value = field === 'memo' ? t.innerText.replace(/\n$/, '') : (t.textContent ?? '');
  if (!value.trim()) t.innerHTML = '';
  state = { ...state, petInfo: { ...state.petInfo, [field]: value } };
  save();
});

const photoInput = $<HTMLInputElement>('#photoInput');
photoInput.addEventListener('change', () => {
  const file = photoInput.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    // 인쇄용으로 긴 변 1200px 까지 줄여 저장한다.
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    const c = document.createElement('canvas');
    c.width = Math.round(image.width * scale);
    c.height = Math.round(image.height * scale);
    c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    state = parseBinderState({ ...state, petPhoto: c.toDataURL('image/jpeg', 0.88) });
    render();
    save();
    toast('사진이 등록되었습니다.');
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    toast('사진 파일을 읽을 수 없습니다.');
  };
  image.src = url;
});

// ---- 인쇄
$('#btnPrint').addEventListener('click', () => window.print());

// ---- 화면 폭에 맞춰 A4 페이지 축소
let printing = false;
function fitPagesToScreen() {
  const A4_PX = 794; // 210mm
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const z = !printing && vw - 16 < A4_PX ? Math.max(0.25, (vw - 16) / A4_PX) : 1;
  pagesEl.querySelectorAll<HTMLElement>('.a4-page').forEach((pg) => (pg.style.zoom = z === 1 ? '' : String(z)));
}
window.addEventListener('resize', fitPagesToScreen);
window.addEventListener('beforeprint', () => {
  printing = true;
  fitPagesToScreen();
});
window.addEventListener('afterprint', () => {
  printing = false;
  fitPagesToScreen();
});

render();
