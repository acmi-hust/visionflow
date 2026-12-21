#!/usr/bin/env bash
# Chuẩn hoá clip quay tay thành video mẫu DÙNG CHUNG cho 3 phương án:
# 1280x720 (hoặc 720x1280 nếu quay dọc), 30 fps, H.264 main, không tiếng, tối đa 30 s.
#
#   tools/prepare_video.sh input.mov hand_sang_tot          -> common/videos/hand_sang_tot.mp4
#   START=24 DUR=30 tools/prepare_video.sh in.webm ten   -> cắt đoạn 24s..54s
#   DARKEN=1 tools/prepare_video.sh in.mp4 ten_thieu_sang  -> giả lập thiếu sáng (tối + nhiễu cảm biến)
#   tools/prepare_video.sh --synthetic                      -> common/videos/_synthetic_720p.mp4 (không có tay,
#                                                               chỉ để chạy thử pipeline)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/common/videos"; mkdir -p "$OUT_DIR"

if [[ ${1:-} == --synthetic ]]; then
  ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=1280x720:rate=30" -t 20 \
    -c:v libx264 -crf 28 -pix_fmt yuv420p -profile:v main -movflags +faststart "$OUT_DIR/_synthetic_720p.mp4"
  echo "✓ $OUT_DIR/_synthetic_720p.mp4"; exit 0
fi

IN=${1:?input video}; NAME=${2:?tên output (không đuôi)}
START=${START:-0}; DUR=${DUR:-30}
VF="scale='if(gt(iw,ih),1280,720)':'if(gt(iw,ih),720,1280)':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2,fps=30"
# Thiếu sáng: giảm sáng + gamma, giảm bão hoà, thêm nhiễu thời gian (giống camera điện thoại phòng tối)
[[ ${DARKEN:-0} == 1 ]] && VF="$VF,eq=brightness=-0.12:gamma=0.55:saturation=0.7,noise=alls=7:allf=t"
ffmpeg -loglevel error -y -ss "$START" -i "$IN" -t "$DUR" -an -vf "$VF" \
  -c:v libx264 -crf 20 -maxrate 5M -bufsize 10M -preset medium -pix_fmt yuv420p -profile:v main -movflags +faststart \
  "$OUT_DIR/$NAME.mp4"
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,duration -of csv=p=0 "$OUT_DIR/$NAME.mp4" \
  | awk -F, '{printf "✓ %s  %sx%s  %s fps  %.1f s\n", "'"$OUT_DIR/$NAME.mp4"'", $1, $2, $3, $4}'
