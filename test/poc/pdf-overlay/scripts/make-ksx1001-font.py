# 정적 Regular -> KS X 1001 완성형 한글 2350자 + ASCII + 기호(euc-kr 전 영역) 사전 서브셋. 사용: python -I scripts/make-ksx1001-font.py (fonttools 필요)
import sys
from fontTools import subset
chars = set(chr(c) for c in range(0x20, 0x7f))
for hi in range(0xA1, 0xFE):
    for lo in range(0xA1, 0xFF):
        try: chars.add(bytes([hi, lo]).decode('euc-kr'))
        except UnicodeDecodeError: pass
chars |= set('똠뷁쒦')  # 테스트용 비-KSX1001 음절(실제로는 현대 한글 11172자 중 누락분 대비 필요)
opts = subset.Options(); opts.layout_features = ['kern']; opts.name_IDs = ['*']; opts.notdef_outline = True
f = subset.load_font('fonts/NotoSansKR-Regular-static.ttf', opts)
s = subset.Subsetter(opts); s.populate(text=''.join(sorted(chars))); s.subset(f)
subset.save_font(f, 'fonts/NotoSansKR-Regular-ksx1001.ttf', opts)
print(len(chars), 'chars')
