#!/usr/bin/env bash
# Lấy mẫu %CPU của trình duyệt TRONG LÚC chạy benchmark (lượt đo riêng, không mở DevTools).
#
#   tools/cpu_sample.sh desktop 30            # Linux: tổng %CPU mọi tiến trình Chrome
#   tools/cpu_sample.sh android 30            # Android qua adb: Chrome (com.android.chrome*)
#   PATTERN=firefox tools/cpu_sample.sh desktop 30
#
# In ra mỗi giây + trung bình. %CPU kiểu top: 100% = 1 lõi; cột "norm" = chia cho số lõi.
# Windows/macOS: dùng Task Manager / Activity Monitor (hoặc Chrome Task Manager Shift+Esc).
# iOS: Safari Web Inspector -> Timelines -> CPU (cần máy Mac).
# Kết quả trung bình ghi vào results/<thiết-bị>/manual.json trường "cpu".
set -euo pipefail
MODE=${1:-desktop}; SECS=${2:-30}
PATTERN=${PATTERN:-chrome}

if [[ $MODE == android ]]; then
  command -v adb >/dev/null || { echo "Cần adb (Android platform-tools) + bật USB debugging"; exit 1; }
  CORES=$(adb shell nproc | tr -d '\r')
  sample() { adb shell top -b -n 2 -d 1 -o %CPU,ARGS 2>/dev/null | tr -d '\r' \
      | awk -v pat="$PATTERN" '/^ *%CPU/{blk++} blk==2 && tolower($0) ~ pat {s+=$1} END{printf "%.1f", s}'; }
else
  CORES=$(nproc)
  sample() { top -b -n 2 -d 1 -w 512 | awk -v pat="$PATTERN" \
      '/^ *PID/{blk++; for(i=1;i<=NF;i++) if($i=="%CPU") c=i; next} blk==2 && tolower($0) ~ pat {s+=$c} END{printf "%.1f", s}'; }
fi

echo "mode=$MODE cores=$CORES pattern=$PATTERN seconds=$SECS"
echo "t,cpu_pct,norm_pct"
sum=0; n=0
for ((t=1; t<=SECS; t++)); do
  v=$(sample); norm=$(awk -v v="$v" -v c="$CORES" 'BEGIN{printf "%.1f", v/c}')
  echo "$t,$v,$norm"
  sum=$(awk -v a="$sum" -v b="$v" 'BEGIN{print a+b}'); n=$((n+1))
done
awk -v s="$sum" -v n="$n" -v c="$CORES" 'BEGIN{printf "TRUNG BÌNH: %.1f%% (= %.1f%% của %d lõi)\n", s/n, s/n/c, c}'
