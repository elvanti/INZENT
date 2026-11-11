#!/bin/sh
# 가변 폰트 -> 정적 Regular(400) 인스턴스. fonttools는 venv에 설치해 사용(전역 설치 금지):
#   python3 -m venv /tmp/venv && /tmp/venv/bin/pip install fonttools
VENV=${VENV:-/tmp/venv}
$VENV/bin/fonttools varLib.instancer fonts/NotoSansKR-VF.ttf wght=400 -o fonts/NotoSansKR-Regular-static.ttf
