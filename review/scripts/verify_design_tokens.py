#!/usr/bin/env python3
"""DESIGN_SPEC.md v0.2 / tokens.draft.json 독립 검증 (reviewer, 2026-11-11).
읽기 전용. 실행: python3 review/scripts/verify_design_tokens.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = (ROOT / "design/DESIGN_SPEC.md").read_text(encoding="utf-8")
TOK = json.loads((ROOT / "design/tokens.draft.json").read_text(encoding="utf-8"))
PRIM = TOK["color"]["primitive"]

# ---------- WCAG 2.x ----------
def lum(hexv):
    h = hexv.lstrip("#")
    ch = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in ch]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

def cr(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)

def prim(name):  # "slate-900" / "white"
    if "-" in name:
        g, s = name.rsplit("-", 1)
        return PRIM[g][s]["$value"]
    return PRIM[name]["$value"]

# ---------- 1. 문서 대비 표 재계산 ----------
T, N = 4.5, 3.0
DOC = [  # (라벨, 전경, 배경, 문서 수치, 기준)
 ("L 본문", "slate-900", "white", "17.85", T),
 ("L 본문 on canvas", "slate-900", "slate-50", "17.06", T),
 ("L 보조", "slate-600", "white", "7.58", T),
 ("L 보조 on canvas", "slate-600", "slate-50", "7.25", T),
 ("L 흐린", "slate-500", "white", "4.76", T),
 ("L 흐린 on canvas", "slate-500", "slate-50", "4.55", T),
 ("L 흐린 on surface-muted (문서: 금지)", "slate-500", "slate-100", "4.34", T),
 ("L 주 버튼/링크", "white", "blue-700", "6.70", T),
 ("L 주 버튼 hover", "white", "blue-800", "8.72", T),
 ("L primary-subtle", "blue-800", "blue-50", "8.02", T),
 ("L success solid", "white", "green-700", "5.01", T),
 ("L success subtle", "green-800", "green-50", "6.81", T),
 ("L warning solid", "slate-900", "amber-500", "8.31", T),
 ("L warning subtle", "amber-900", "amber-50", "8.75", T),
 ("L danger solid", "white", "red-700", "6.47", T),
 ("L danger subtle", "red-800", "red-50", "7.60", T),
 ("L info solid", "white", "sky-700", "5.93", T),
 ("L info subtle", "sky-800", "sky-50", "7.10", T),
 ("L 입력 보더", "slate-500", "white", "4.76", N),
 ("L 포커스 링", "blue-700", "white", "6.70", N),
 ("D 본문 / night-950", "slate-100", "night-950", "17.09", T),
 ("D 본문 / night-900", "slate-100", "night-900", "15.5", T),
 ("D 본문 / night-800", "slate-100", "night-800", "13.78", T),
 ("D 보조", "slate-300", "night-800", "10.2", T),
 ("D 흐린 / night-900", "slate-400", "night-900", "6.62", T),
 ("D 흐린 / night-800", "slate-400", "night-800", "5.89", T),
 ("D 주 버튼", "night-950", "blue-400", "7.37", T),
 ("D 링크 on surface-muted", "blue-400", "night-800", "5.94", T),
 ("D primary-subtle", "blue-200", "blue-950", "10.3", T),
 ("D success subtle", "green-400", "green-950", "8.81", T),
 ("D warning subtle", "amber-400", "amber-950", "9.50", T),
 ("D danger subtle", "red-400", "red-950", "6.09", T),
 ("D info subtle", "sky-400", "sky-950", "7.40", T),
 ("D success on-solid", "night-950", "green-400", "10.7", T),
 ("D warning on-solid", "night-950", "amber-400", "11.2", T),
 ("D danger on-solid", "night-950", "red-400", "6.77", T),
 ("D info on-solid", "night-950", "sky-400", "8.74", T),
 ("D 입력 보더 / night-950", "slate-500", "night-950", "3.93", N),
 ("D 입력 보더 / night-900", "slate-500", "night-900", "3.56", N),
 ("D 입력 보더 / night-800", "slate-500", "night-800", "3.17", N),
 ("D 포커스 링", "blue-300", "night-950", "10.4", N),
]
print("## 1. 문서 대비 표 재계산\n")
print("| 용도 | 전경 / 배경 | 문서 | 재계산 | 차이 | 기준 | 판정 | 수치 일치 |")
print("|---|---|---|---|---|---|---|---|")
mism = fails = 0
for label, fg, bg, doc, th in DOC:
    v = cr(prim(fg), prim(bg))
    docs = doc; doc = float(docs)
    dec = len(docs.split('.')[1])  # 문서가 적은 자릿수 그대로 비교
    same = abs(round(v, dec) - doc) < 10 ** -dec / 2 + 1e-9
    ok = v >= th
    mism += (not same); fails += (not ok)
    print(f"| {label} | {fg} / {bg} | {docs} | {v:.3f} | {v-doc:+.3f} | {th} | {'통과' if ok else '**미달**'} | {'일치' if same else '**불일치**'} |")
print(f"\n합계 {len(DOC)}쌍: 기준 미달 {fails}, 문서 수치 불일치 {mism}\n")

# ---------- 2. 의미 토큰 전수 조합 ----------
def resolve(ref):
    m = re.fullmatch(r"\{(.+)\}", ref)
    node = TOK
    for p in m.group(1).split("."):
        node = node[p]
    return node["$value"], m.group(1).replace("color.primitive.", "").replace(".", "-")

print("## 2. 의미 토큰 조합 전수 계산 (문서 표에 없는 쌍 포함)\n")
for mode in ("light", "dark"):
    S = TOK["color"]["semantic"][mode]
    def g(path):
        node = S
        for p in path.split("."):
            node = node[p]
        return resolve(node["$value"])
    bgs = ["bg.canvas", "surface.DEFAULT", "surface.muted", "surface.overlay"]
    pairs = []
    for t in ("text.primary", "text.secondary", "text.muted", "text.link"):
        for b in bgs: pairs.append((t, b, T, "텍스트"))
    for b in ("primary.DEFAULT", "primary.hover", "primary.active"):
        pairs.append(("primary.on-primary", b, T, "텍스트"))
    pairs.append(("primary.on-subtle", "primary.subtle", T, "텍스트"))
    for st in ("success", "warning", "danger", "info"):
        pairs.append((f"{st}.on-solid", f"{st}.solid", T, "텍스트"))
        pairs.append((f"{st}.on-subtle", f"{st}.subtle", T, "텍스트"))
        for b in ("surface.DEFAULT", "surface.muted"):
            pairs.append((f"{st}.solid", b, N, "비텍스트(아이콘·배지 경계)"))
            pairs.append((f"{st}.on-subtle", b, T, "텍스트(오류 문구 등으로 전용 시)"))
    for b in bgs:
        pairs.append(("border.control", b, N, "비텍스트"))
        pairs.append(("focus-ring", b, N, "비텍스트"))
        pairs.append(("border.subtle", b, N, "장식(면제, 참고)"))
    for b in ("primary.DEFAULT", "primary.subtle", "danger.solid"):
        pairs.append(("focus-ring", b, N, "비텍스트(offset 없을 때 인접, 참고)"))
    pairs.append(("text.inverse", "text.primary", T, "텍스트(반전 표면 가정)"))
    pairs.append(("text.inverse", "primary.DEFAULT", T, "텍스트"))
    pairs.append(("text.disabled", "surface.muted", T, "비활성(면제, 참고)"))
    pairs.append(("text.disabled", "surface.DEFAULT", T, "비활성(면제, 참고)"))
    pairs.append(("text.link", "text.primary", N, "링크-본문 구분(밑줄 없을 때 3:1, G183)"))
    pairs.append(("primary.DEFAULT", "surface.DEFAULT", N, "비텍스트(버튼 경계)"))
    pairs.append(("primary.subtle", "surface.DEFAULT", N, "secondary 버튼 경계(참고)"))
    pairs.append(("primary.subtle", "bg.canvas", N, "secondary 버튼 경계(참고)"))
    print(f"### {mode}\n")
    print("| 전경 토큰 | 배경 토큰 | 원시(전경/배경) | 대비 | 기준 | 판정 | 구분 |")
    print("|---|---|---|---|---|---|---|")
    for f, b, th, kind in pairs:
        (fv, fn), (bv, bn) = g(f), g(b)
        v = cr(fv, bv)
        print(f"| {f} | {b} | {fn} / {bn} | {v:.2f} | {th} | {'통과' if v >= th else '**미달**'} | {kind} |")
    print()

# ---------- 3. 참조 해소·고아 ----------
print("## 3. JSON 참조 해소 / 고아 원시 토큰\n")
refs, bad = set(), []
def walk(node, path):
    if isinstance(node, dict):
        if "$value" in node:
            v = node["$value"]
            if isinstance(v, str) and v.startswith("{"):
                try:
                    resolve(v); refs.add(v.strip("{}"))
                except Exception:
                    bad.append((".".join(path), v))
            return
        for k, c in node.items():
            if not k.startswith("$"): walk(c, path + [k])
walk(TOK, [])
allprim = set()
def walkp(node, path):
    if "$value" in node: allprim.add("color.primitive." + ".".join(path)); return
    for k, c in node.items():
        if not k.startswith("$"): walkp(c, path + [k])
walkp(PRIM, [])
print(f"- 참조 총 {len(refs)}종(고유), 해소 실패: {bad if bad else '없음'}")
print(f"- 원시 토큰 {len(allprim)}개 중 의미 토큰이 참조하지 않는 것: {sorted(allprim - refs) or '없음'}")
for mode in ("light", "dark"): pass
def keys(node, pre=""):
    out = set()
    for k, c in node.items():
        if k.startswith("$"): continue
        if "$value" in c: out.add(pre + k)
        else: out |= keys(c, pre + k + ".")
    return out
kl, kd = keys(TOK["color"]["semantic"]["light"]), keys(TOK["color"]["semantic"]["dark"])
print(f"- light/dark 의미 토큰 키 집합: light {len(kl)}개, dark {len(kd)}개, 차집합: {sorted(kl ^ kd) or '없음'}\n")

# ---------- 4. 문서 CSS 블록 vs JSON ----------
print("## 4. 문서 CSS 블록 vs tokens.draft.json\n")
blocks = re.findall(r"```css\n(.*?)```", SPEC, re.S)
decl = lambda s: dict((m.group(1), m.group(2).strip()) for m in re.finditer(r"(--[\w-]+)\s*:\s*([^;]+);", s))
css_prim = decl(blocks[0])
sem = blocks[1]
i_dark = sem.index("[data-theme='dark'] {")
i_cmt = sem.index("/* [MVP")
css_light, css_dark = decl(sem[:i_dark]), decl(sem[i_dark:i_cmt])
css_base = decl(blocks[2])

# 4-1 원시
jp = {}
for p in allprim:
    parts = p.split(".")[2:]
    node = PRIM
    for x in parts: node = node[x]
    jp["--" + "-".join(parts)] = node["$value"]
d1 = [(k, css_prim.get(k), jp.get(k)) for k in sorted(set(css_prim) | set(jp)) if (css_prim.get(k) or "").lower() != (jp.get(k) or "").lower()]
print(f"- 원시 팔레트: 문서 {len(css_prim)}개 / JSON {len(jp)}개, 불일치: {d1 or '없음'}")

# 4-2 의미: 값(참조 대상) 비교는 '이름 규칙'과 분리. JSON 규칙($description) 그대로: --color-{경로-kebab}, DEFAULT 생략 가정
def jsem(mode):
    out = {}
    for k in keys(TOK["color"]["semantic"][mode]):
        node = TOK["color"]["semantic"][mode]
        for x in k.split("."): node = node[x]
        name = "--color-" + "-".join(x for x in k.split(".") if x != "DEFAULT")
        out[name] = "var(--" + node["$value"].strip("{}").replace("color.primitive.", "").replace(".", "-") + ")"
    return out
for mode, css in (("light", css_light), ("dark", css_dark)):
    j = jsem(mode)
    only_css, only_json = sorted(set(css) - set(j)), sorted(set(j) - set(css))
    valdiff = [(k, css[k], j[k]) for k in sorted(set(css) & set(j)) if css[k] != j[k]]
    print(f"- 의미({mode}): 문서 {len(css)}개 / JSON 규칙 생성 {len(j)}개")
    print(f"  - 문서에만 있는 이름: {only_css or '없음'}")
    print(f"  - JSON 규칙으로만 생기는 이름: {only_json or '없음'}")
    print(f"  - 같은 이름의 값 불일치: {valdiff or '없음'}")
    # 이름 차이를 무시하고 값만 대조(수동 매핑)
    alias = {"--color-on-primary": "--color-primary-on-primary", "--color-on-primary-subtle": "--color-primary-on-subtle"}
    vd = [(k, css[k], j[alias[k]]) for k in alias if k in css and css[k] != j[alias[k]]]
    print(f"  - 이름 매핑(on-primary 계열) 후 값 불일치: {vd or '없음'}")

# 4-3 기본 토큰: $description 규칙 '--{그룹}-{키}' 를 문자 그대로(전체 경로 kebab) 적용
def flat(node, path, out):
    for k, c in node.items():
        if k.startswith("$"): continue
        if "$value" in c: out["--" + "-".join(path + [k])] = c["$value"]
        else: flat(c, path + [k], out)
jb = {}
for grp in ("space", "radius", "size", "font", "shadow", "motion"):
    flat(TOK[grp], [grp], jb)
print(f"- 기본 토큰: 문서 {len(css_base)}개 / JSON(전체 경로 kebab) {len(jb)}개")
print(f"  - 문서에만 있는 이름: {sorted(set(css_base) - set(jb))}")
print(f"  - JSON 규칙으로만 생기는 이름: {sorted(set(jb) - set(css_base))}")
def norm(v):
    if isinstance(v, dict) and "offsetX" in v:
        z = lambda x: "0" if x == "0px" else x
        return f"{z(v['offsetX'])} {z(v['offsetY'])} {z(v['blur'])} {v['color']}"
    if isinstance(v, list): return v
    return v
vd = []
for k in sorted(set(css_base) & set(jb)):
    a, b = css_base[k], norm(jb[k])
    if isinstance(b, list):
        b = ", ".join(x if re.fullmatch(r"[\w-]+", x) and " " not in x else f"'{x}'" for x in b)
    if a != b and not (a == "0" and b == "0px"): vd.append((k, a, b))
print(f"  - 같은 이름의 값 불일치: {vd or '없음'}")
# 이름 규칙 차이를 걷어내고 값 대조
m2 = {}
for k, v in jb.items():
    k2 = k.replace("--font-style-", "--font-").replace("--motion-", "--")
    m2[k2] = v
vd2 = []
for k in sorted(set(css_base) & set(m2)):
    a, b = css_base[k], m2[k]
    if isinstance(b, dict) and "fontSize" in b: b = f"{b['fontWeight']} {b['fontSize']}/{b['lineHeight']} var(--font-family-sans)"
    elif isinstance(b, dict): b = norm(b)
    elif isinstance(b, list) and all(isinstance(x, (int, float)) for x in b): b = "cubic-bezier(" + ", ".join(str(x) for x in b) + ")"
    elif isinstance(b, list): b = ", ".join(x if " " not in x else f"'{x}'" for x in b)
    if a != b and not (a == "0" and b == "0px"): vd2.append((k, a, b))
print(f"  - 접두사(font-style-, motion-) 제거 매핑 후: 문서에만 {sorted(set(css_base) - set(m2))}, JSON에만 {sorted(set(m2) - set(css_base))}, 값 불일치 {vd2 or '없음'}")

# 4-4 문서 본문/샘플이 쓰는 var() 가 정의돼 있는가
used = set(re.findall(r"var\((--[\w-]+)\)", SPEC))
defined = set(css_prim) | set(css_light) | set(css_dark) | set(css_base)
print(f"- 문서에서 var()로 쓰였으나 문서 CSS 블록에 정의가 없는 변수: {sorted(used - defined) or '없음'}")
btn = blocks[3]
hard = re.findall(r"#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)", btn)
primref = [v for v in re.findall(r"var\((--[\w-]+)\)", btn) if v in css_prim]
lits = sorted(set(re.findall(r"(?<![\w-])\d+px", btn)))
print(f"- 버튼 샘플의 하드코딩 색(#/rgb): {hard or '없음'}; 원시 토큰 직접 참조: {primref or '없음'}")
print(f"- 버튼 샘플의 토큰 아닌 길이 리터럴: {lits or '없음'}")
