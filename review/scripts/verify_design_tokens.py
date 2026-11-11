#!/usr/bin/env python3
"""DESIGN_SPEC.md v0.3 / tokens.draft.json 독립 검증 (reviewer, 2026-11-11).
v0.2용 스크립트(커밋 8c1711f)를 v0.3 JSON 구조에 맞게 다시 썼다. 이름 생성은 JSON $description 규칙을
이 파일에서 따로 구현한다(packages/design-tokens 의 빌드 코드를 가져다 쓰지 않는다).
읽기 전용. 실행: python3 review/scripts/verify_design_tokens.py
"""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = (ROOT / "design/DESIGN_SPEC.md").read_text(encoding="utf-8")
TOK = json.loads((ROOT / "design/tokens.draft.json").read_text(encoding="utf-8"))
PRIM = TOK["color"]["primitive"]

def lum(hexv):
    h = hexv.lstrip("#")
    ch = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in ch]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

def cr(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)

def prim(name):
    if "-" in name:
        g, s = name.rsplit("-", 1)
        return PRIM[g][s]["$value"]
    return PRIM[name]["$value"]

# ---------- 1. 문서 §2-5 대비 표 (v0.3, 손으로 옮김) ----------
T, N = 4.5, 3.0
BELOW = "문서가 미달로 표기"
DOC = [  # (라벨, 전경, 배경, 문서 수치, 기준, 문서가 미달로 적었는가)
 ("L 본문", "slate-900", "white", "17.85", T, 0),
 ("L 본문 on canvas", "slate-900", "slate-50", "17.06", T, 0),
 ("L 보조", "slate-600", "white", "7.58", T, 0),
 ("L 보조 on canvas", "slate-600", "slate-50", "7.24", T, 0),
 ("L 흐린", "slate-500", "white", "4.76", T, 0),
 ("L 흐린 on canvas", "slate-500", "slate-50", "4.55", T, 0),
 ("L 흐린 on surface-muted", "slate-500", "slate-100", "4.34", T, 1),
 ("L 주 버튼/링크", "white", "blue-700", "6.70", T, 0),
 ("L 주 버튼 hover", "white", "blue-800", "8.72", T, 0),
 ("L primary-subtle", "blue-800", "blue-50", "8.01", T, 0),
 ("L success solid", "white", "green-700", "5.02", T, 0),
 ("L success subtle", "green-800", "green-50", "6.81", T, 0),
 ("L warning solid", "slate-900", "amber-500", "8.31", T, 0),
 ("L warning subtle", "amber-900", "amber-50", "8.75", T, 0),
 ("L danger solid", "white", "red-700", "6.47", T, 0),
 ("L danger subtle", "red-800", "red-50", "7.60", T, 0),
 ("L info solid", "white", "sky-700", "5.93", T, 0),
 ("L info subtle", "sky-800", "sky-50", "7.09", T, 0),
 ("L 입력 보더", "slate-500", "white", "4.76", N, 0),
 ("L 포커스 링", "blue-700", "white", "6.70", N, 0),
 ("D 본문 / night-950", "slate-100", "night-950", "17.09", T, 0),
 ("D 본문 / night-900", "slate-100", "night-900", "15.48", T, 0),
 ("D 본문 / night-800", "slate-100", "night-800", "13.78", T, 0),
 ("D 보조", "slate-300", "night-800", "10.17", T, 0),
 ("D 흐린 / night-900", "slate-400", "night-900", "6.61", T, 0),
 ("D 흐린 / night-800", "slate-400", "night-800", "5.89", T, 0),
 ("D 주 버튼", "night-950", "blue-400", "7.36", T, 0),
 ("D 링크 on surface-muted", "blue-400", "night-800", "5.94", T, 0),
 ("D primary-subtle", "blue-200", "blue-950", "10.34", T, 0),
 ("D success subtle", "green-400", "green-950", "8.80", T, 0),
 ("D warning subtle", "amber-400", "amber-950", "9.50", T, 0),
 ("D danger subtle", "red-400", "red-950", "6.10", T, 0),
 ("D info subtle", "sky-400", "sky-950", "7.40", T, 0),
 ("D success on-solid", "night-950", "green-400", "10.74", T, 0),
 ("D warning on-solid", "night-950", "amber-400", "11.22", T, 0),
 ("D danger on-solid", "night-950", "red-400", "6.77", T, 0),
 ("D info on-solid", "night-950", "sky-400", "8.74", T, 0),
 ("D 입력 보더 / night-950", "slate-500", "night-950", "3.93", N, 0),
 ("D 입력 보더 / night-900", "slate-500", "night-900", "3.56", N, 0),
 ("D 입력 보더 / night-800", "slate-500", "night-800", "3.17", N, 0),
 ("D 포커스 링", "blue-300", "night-950", "10.38", N, 0),
 ("L text-danger / white", "red-800", "white", "8.31", T, 0),
 ("L text-danger / surface-muted", "red-800", "slate-100", "7.59", T, 0),
 ("D text-danger / night-900", "red-400", "night-900", "6.13", T, 0),
 ("D text-danger / night-800", "red-400", "night-800", "5.46", T, 0),
 ("L text-placeholder / white", "slate-600", "white", "7.58", T, 0),
 ("L text-placeholder / canvas", "slate-600", "slate-50", "7.24", T, 0),
 ("L text-placeholder / surface-muted", "slate-600", "slate-100", "6.92", T, 0),
 ("D text-placeholder / night-950", "slate-400", "night-950", "7.30", T, 0),
 ("D text-placeholder / night-900", "slate-400", "night-900", "6.61", T, 0),
 ("D text-placeholder / night-800", "slate-400", "night-800", "5.89", T, 0),
 ("L border-error / white", "red-700", "white", "6.47", N, 0),
 ("L border-error / surface-muted", "red-700", "slate-100", "5.91", N, 0),
 ("D border-error / night-900", "red-400", "night-900", "6.13", N, 0),
 ("D border-error / night-800", "red-400", "night-800", "5.46", N, 0),
 ("L warning-solid 표면 위 / white", "amber-500", "white", "2.15", N, 1),
 ("L warning-solid 표면 위 / slate-100", "amber-500", "slate-100", "1.96", N, 1),
 ("L warning-on-subtle / white", "amber-900", "white", "9.07", T, 0),
 ("L warning-on-subtle / slate-100", "amber-900", "slate-100", "8.28", T, 0),
 ("L 링크 대 본문", "blue-700", "slate-900", "2.66", N, 1),
 ("D 링크 대 본문", "blue-400", "slate-100", "2.32", N, 1),
 ("L 포커스 링 대 주 버튼", "blue-700", "blue-700", "1.00", N, 1),
]
print("## 1. 문서 §2-5 대비 표 재계산 (v0.3)\n")
print("| 용도 | 전경 / 배경 | 문서 | 재계산 | 기준 | 판정 | 수치 일치 |")
print("|---|---|---|---|---|---|---|")
mism = fails = flagged = 0
for label, fg, bg, docs, th, below in DOC:
    v = cr(prim(fg), prim(bg))
    dec = len(docs.split(".")[1])
    same = f"{v:.{dec}f}" == docs
    ok = v >= th
    mism += (not same)
    if not ok and below: flagged += 1; verdict = "미달(문서도 제약 표기)"
    elif not ok: fails += 1; verdict = "**미달(문서 미표기)**"
    elif below: fails += 1; verdict = "**문서는 미달, 계산은 통과**"
    else: verdict = "통과"
    print(f"| {label} | {fg} / {bg} | {docs} | {v:.3f} | {th} | {verdict} | {'일치' if same else '**불일치**'} |")
print(f"\n합계 {len(DOC)}쌍: 문서가 표기하지 않은 미달·판정 오류 {fails}, 문서가 제약으로 표기한 미달 {flagged}, 수치 불일치 {mism}\n")

# ---------- 2. 의미 토큰 조합 전수 ----------
def resolve(ref):
    path = ref.strip("{}")
    node = TOK
    for p in path.split("."): node = node[p]
    return node["$value"], path.replace("color.primitive.", "").replace(".", "-")

print("## 2. 의미 토큰 조합 전수 계산\n")
BGS = ["bg.canvas", "surface.DEFAULT", "surface.muted", "surface.overlay"]
for mode in ("light", "dark"):
    S = TOK["color"]["semantic"][mode]
    def g(path):
        node = S
        for p in path.split("."): node = node[p]
        return resolve(node["$value"])
    pairs = []
    for t in ("text.primary", "text.secondary", "text.muted", "text.link", "text.danger", "text.placeholder"):
        for b in BGS: pairs.append((t, b, T, "텍스트"))
    for b in ("primary.DEFAULT", "primary.hover", "primary.active"):
        pairs.append(("on-primary.DEFAULT", b, T, "텍스트"))
    pairs.append(("on-primary.subtle", "primary.subtle", T, "텍스트"))
    for st in ("success", "warning", "danger", "info"):
        pairs.append((f"{st}.on-solid", f"{st}.solid", T, "텍스트"))
        pairs.append((f"{st}.on-subtle", f"{st}.subtle", T, "텍스트"))
        for b in BGS:
            pairs.append((f"{st}.solid", b, N, "비텍스트(표면 위 아이콘·경계)"))
            pairs.append((f"{st}.on-subtle", b, T, "텍스트(표면 위 문구)"))
    for b in BGS:
        pairs.append(("border.control", b, N, "비텍스트"))
        pairs.append(("border.error", b, N, "비텍스트"))
        pairs.append(("focus-ring", b, N, "비텍스트"))
    pairs.append(("border.error", "border.control", N, "오류 경계 대 기본 경계(색만으로 구분 시, 참고)"))
    pairs.append(("text.placeholder", "text.primary", N, "placeholder 대 입력값(참고)"))
    pairs.append(("text.placeholder", "text.secondary", N, "placeholder 대 보조 텍스트(참고)"))
    pairs.append(("text.placeholder", "text.muted", N, "placeholder 대 흐린 텍스트(참고)"))
    pairs.append(("text.disabled", "surface.DEFAULT", T, "비활성(면제, 참고)"))
    pairs.append(("text.placeholder", "text.disabled", N, "placeholder 대 비활성 텍스트(참고)"))
    pairs.append(("focus-ring", "primary.DEFAULT", N, "offset 없을 때(참고)"))
    pairs.append(("focus-ring", "danger.solid", N, "offset 없을 때(참고)"))
    pairs.append(("focus-ring", "border.error", N, "오류 입력에 포커스(참고)"))
    pairs.append(("text.link", "text.primary", N, "링크 대 본문(밑줄 규칙 근거)"))
    print(f"### {mode}\n")
    print("| 전경 토큰 | 배경 토큰 | 원시(전경/배경) | 대비 | 기준 | 판정 | 구분 |")
    print("|---|---|---|---|---|---|---|")
    for f, b, th, kind in pairs:
        (fv, fn), (bv, bn) = g(f), g(b)
        v = cr(fv, bv)
        print(f"| {f} | {b} | {fn} / {bn} | {v:.2f} | {th} | {'통과' if v >= th else '**미달**'} | {kind} |")
    print()

# ---------- 3. 참조·고아 ----------
def leaves(node, path=(), typ=None):
    typ = node.get("$type", typ)
    if "$value" in node:
        yield path, node["$value"], typ
        return
    for k, c in node.items():
        if not k.startswith("$"): yield from leaves(c, path + (k,), typ)

ALL = list(leaves(TOK))
paths = {".".join(p) for p, _, _ in ALL}
refs = {v.strip("{}") for _, v, _ in ALL if isinstance(v, str) and v.startswith("{")}
print("## 3. JSON 참조 해소 / 고아\n")
print(f"- 리프 토큰 {len(ALL)}개, 고유 참조 {len(refs)}종, 해소 실패: {sorted(refs - paths) or '없음'}")
allprim = {p for p in paths if p.startswith("color.primitive.")}
print(f"- 원시 색 {len(allprim)}개 중 참조되지 않는 것: {sorted(allprim - refs) or '없음'}")
nonprim = sorted(r for r in refs if not r.startswith("color.primitive."))
print(f"- color.primitive 밖을 가리키는 참조: {nonprim or '없음'}")
kl = {".".join(p[3:]) for p, _, _ in ALL if p[:3] == ("color", "semantic", "light")}
kd = {".".join(p[3:]) for p, _, _ in ALL if p[:3] == ("color", "semantic", "dark")}
print(f"- 의미 토큰 키: light {len(kl)}개, dark {len(kd)}개, 차집합: {sorted(kl ^ kd) or '없음'}\n")

# ---------- 4. 이름·값: JSON 규칙 생성 vs 문서 CSS 블록 vs 빌드 생성물 ----------
def name(path):  # $description (1)(2)(3)
    p = list(path)
    if p[:2] == ["color", "primitive"]: p = p[2:]
    elif p[:2] == ["color", "semantic"]: p = ["color"] + p[3:]
    return "--" + "-".join(x for x in p if x != "DEFAULT")

def fam(x): return f"'{x}'" if " " in x else x
def num(x): return str(int(x)) if float(x) == int(x) else str(x)
def ser(v, typ):  # $description [값 직렬화]
    if isinstance(v, str) and v.startswith("{"): return f"var({name(v.strip('{}').split('.'))})"
    if typ == "typography": return f"{v['fontWeight']} {v['fontSize']}/{v['lineHeight']} var(--font-family-sans)"
    if typ == "fontFamily": return ", ".join(fam(x) for x in v)
    if typ == "shadow":
        parts = [v["offsetX"], v["offsetY"], v["blur"]] + ([] if v["spread"] == "0px" else [v["spread"]]) + [v["color"]]
        return " ".join(parts)
    if typ == "cubicBezier": return "cubic-bezier(" + ", ".join(num(x) for x in v) + ")"
    return str(v)

gen = {"root": {}, "light": {}, "dark": {}}
dups = []
for p, v, typ in ALL:
    scope = p[2] if p[:2] == ("color", "semantic") else "root"
    n = name(p)
    if n in gen[scope]: dups.append(n)
    gen[scope][n] = ser(v, typ)
for m in ("light", "dark"):
    dups += sorted(set(gen["root"]) & set(gen[m]))

def decl(s): return {m.group(1): m.group(2).strip() for m in re.finditer(r"(--[\w-]+)\s*:\s*([^;]+);", s)}
def split_css(text):
    """root / light / dark 블록별 선언"""
    out = {"root": {}, "light": {}, "dark": {}}
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", text, flags=re.S)):
        sel = sel.strip()
        if "prefers-color-scheme" in sel: continue
        key = "dark" if "dark" in sel else ("light" if "light" in sel else "root")
        out[key].update(decl(body))
    return out

doc_blocks = re.findall(r"```css\n(.*?)```", SPEC.split("\n## 4.")[0], re.S)
doc = split_css("\n".join(doc_blocks))
print("## 4. 이름·값 대조\n")
print(f"- JSON 규칙 생성 이름의 중복: {dups or '없음'}")
def compare(title, a, b, an, bn):
    total = 0
    print(f"\n### {title}\n")
    print(f"| 범위 | {an} | {bn} | {an}에만 | {bn}에만 | 값 불일치 |")
    print("|---|---|---|---|---|---|")
    for scope in ("root", "light", "dark"):
        oa, ob = sorted(set(a[scope]) - set(b[scope])), sorted(set(b[scope]) - set(a[scope]))
        vd = [(k, a[scope][k], b[scope][k]) for k in sorted(set(a[scope]) & set(b[scope])) if a[scope][k].lower() != b[scope][k].lower()]
        total += len(oa) + len(ob) + len(vd)
        print(f"| {scope} | {len(a[scope])} | {len(b[scope])} | {oa or '없음'} | {ob or '없음'} | {vd or '없음'} |")
    print(f"\n불일치 합계: {total}건")
    return total
compare("JSON 규칙 생성 vs 문서 CSS 블록(§2-3, §2-4, §3)", gen, doc, "JSON 규칙", "문서")
built_path = ROOT / "packages/design-tokens/tokens.css"
if built_path.exists():
    built = split_css(built_path.read_text(encoding="utf-8"))
    compare("JSON 규칙 생성 vs packages/design-tokens/tokens.css", gen, built, "JSON 규칙", "생성물")
    compare("문서 CSS 블록 vs packages/design-tokens/tokens.css", doc, built, "문서", "생성물")
    a = (ROOT / "design/tokens.draft.json").read_bytes(); b = (ROOT / "packages/design-tokens/tokens.json").read_bytes()
    print(f"\n- design/tokens.draft.json 과 packages/design-tokens/tokens.json: {'바이트 동일' if a == b else '**다름**'}")

# ---------- 5. 문서 내부 정합 ----------
print("\n## 5. 문서 내부 정합\n")
defined = set().union(*[set(d) for d in doc.values()])
used = set(re.findall(r"var\((--[\w-]+)\)", SPEC))
print(f"- var()로 쓰였으나 문서 CSS 블록에 정의가 없는 변수: {sorted(used - defined) or '없음'}")
inline = set(re.findall(r"`(--[a-z][\w-]*)`", SPEC))
print(f"- 본문 인라인 코드로 언급됐으나 정의가 없는 변수: {sorted(x for x in inline - defined if not x.endswith('-'))  or '없음'}")
btn = re.findall(r"```css\n(.*?)```", SPEC, re.S)[-1]
hard = re.findall(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)", btn)
primref = [v for v in re.findall(r"var\((--[\w-]+)\)", btn) if v in doc["root"] and not re.match(r"--(space|radius|size|border|focus|font|shadow|duration|easing|z-index|breakpoint)", v)]
lits = sorted(set(re.findall(r"(?<![\w-])\d+(?:px|ms|rem)", btn)))
hov = [l.strip() for l in re.sub(r"@media \(hover: hover\) \{.*?\n\}", "", btn, flags=re.S).split("\n") if ":hover" in l]
print(f"- 버튼 샘플: 하드코딩 색 {hard or '없음'}, 원시 색 직접 참조 {primref or '없음'}, 길이 리터럴 {lits or '없음'}, @media (hover: hover) 밖의 :hover {hov or '없음'}")
print(f"- 낡은 표기 잔존: N23 {len(re.findall('N23', SPEC.split('## 7.')[0]))}회(§7 변경 이력 제외), 'draft v0.1' in JSON: {'draft v0.1' in TOK['$description']}")
