#!/bin/sh
# Tải MediaPipe Tasks Vision 0.10.21 + model Hand Landmarker về vendor/ và models/
# (dùng khi mở trang với ?local=1, tự host thay vì CDN). Hai thư mục này không commit (~17 MB).
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
(cd "$T" && npm pack @mediapipe/tasks-vision@0.10.21 >/dev/null && tar xzf mediapipe-tasks-vision-0.10.21.tgz)
mkdir -p vendor models
rm -rf vendor/mediapipe && mv "$T/package" vendor/mediapipe
curl -fL -o models/hand_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
rm -rf "$T"
ls -lh vendor/mediapipe/wasm models
