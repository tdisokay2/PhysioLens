#!/usr/bin/env bash
# Tải benchmark dataset cho PhysioLens. Xem docs/BENCHMARK_DATA.md.
# Cả hai dataset chỉ dành cho nghiên cứu phi thương mại và không được phân phối lại.
# Script không tự chấp nhận giấy phép và không vượt qua đăng nhập.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_ROOT="${PHYSIOLENS_DATA_ROOT:-$ROOT/datasets/raw}"
RESERVE_GB=5   # phần đĩa luôn chừa trống

usage() {
  cat <<'U'
Cách dùng:
  scripts/download_datasets.sh athletepose3d --accept-license [--components data,pose_3d,cam_param]
  scripts/download_datasets.sh fit3d --cookies /đường/dẫn/ngoài/repo/fit3d-cookies.txt [--components info,train,test]

athletepose3d  components: data (35 GB), pose_3d (1.4 GB), cam_param, pose_2d (29 GB, mặc định không tải)
fit3d          components: info, train (18 GB), test (1.4 GB)

--accept-license   bạn đã đọc và đồng ý với giấy phép AthletePose3D:
                   https://github.com/calvinyeungck/AthletePose3D/tree/main/license
--cookies FILE     cookie định dạng Netscape xuất từ trình duyệt sau khi đăng nhập fit3d.imar.ro
--no-extract       chỉ tải và kiểm tra file nén
--delete-archives  xóa file nén sau khi giải nén xong

Đặt PHYSIOLENS_DATA_ROOT để lưu ở ổ đĩa khác.
U
}

die() { echo "LỖI: $*" >&2; exit 1; }

[[ $# -ge 1 ]] || { usage; exit 2; }
DATASET="$1"; shift
ACCEPT=0; COOKIES=""; COMPONENTS=""; EXTRACT=1; DELETE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --accept-license) ACCEPT=1 ;;
    --cookies) COOKIES="${2:?--cookies cần đường dẫn}"; shift ;;
    --components) COMPONENTS="${2:?--components cần giá trị}"; shift ;;
    --no-extract) EXTRACT=0 ;;
    --delete-archives) DELETE=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage; die "không rõ tham số $1" ;;
  esac
  shift
done

free_gb() { df -PB1G "$DATA_ROOT" | awk 'NR==2 {print $4}'; }

need_gb() { # need_gb <GB> <mục đích>
  local free; free="$(free_gb)"
  (( free >= $1 + RESERVE_GB )) ||
    die "$2 cần khoảng $1 GB (+${RESERVE_GB} GB dự phòng), $DATA_ROOT chỉ còn ${free} GB. Giải phóng đĩa hoặc đặt PHYSIOLENS_DATA_ROOT."
}

valid_file() { # kiểm tra cấu trúc file nén/JSON, gồm CRC
  case "$1" in
    *.zip|*.zip.part) unzip -tqq "$1" >/dev/null 2>&1 ;;
    *.tar.gz|*.tar.gz.part) gzip -t "$1" 2>/dev/null ;;
    *.json|*.json.part) python3 -I -c 'import json,sys; json.load(open(sys.argv[1], encoding="utf-8"))' "$1" 2>/dev/null ;;
    *) return 1 ;;
  esac
}

# fetch <url> <đích> <GB> [tham số curl...]
# Marker .ok ghi "size sha256", nhờ đó lần chạy sau không phải kiểm tra CRC lại toàn bộ.
fetch() {
  local url="$1" out="$2" gb="$3"; shift 3
  local part="$out.part"
  if [[ -f "$out" ]]; then
    if [[ -f "$out.ok" && "$(cut -d' ' -f1 "$out.ok")" == "$(stat -c %s "$out")" ]] || valid_file "$out"; then
      [[ -f "$out.ok" ]] || echo "$(stat -c %s "$out") $(sha256sum "$out" | cut -d' ' -f1)" > "$out.ok"
      echo "BỎ QUA (hợp lệ): $out"; return
    fi
    die "$out bị hỏng. Kiểm tra rồi xóa file này trước khi tải lại."
  fi
  if [[ -f "$part" ]] && valid_file "$part"; then
    echo "File .part đã đầy đủ: $part"
  else
    local have=0
    if [[ -f "$part" ]]; then have=$(( $(stat -c %s "$part") / 1073741824 )); fi
    need_gb $(( gb > have ? gb - have : 0 )) "tải $(basename "$out")"
    echo "TẢI: $(basename "$out")"
    curl -fL --retry 5 --retry-delay 10 --connect-timeout 30 -C - "$@" -o "$part" "$url" ||
      die "tải $(basename "$out") thất bại. Chạy lại để tiếp tục từ file .part."
  fi
  if head -c 512 "$part" | grep -aqiE '<!doctype html|<html'; then
    rm -f "$part"
    die "máy chủ trả về trang HTML thay vì dữ liệu (hết phiên đăng nhập, chưa được duyệt, hoặc Google Drive hết quota). Thử lại sau."
  fi
  valid_file "$part" || die "$part chưa đầy đủ hoặc bị hỏng. Chạy lại để tải tiếp; nếu vẫn lỗi, xóa file .part."
  mv "$part" "$out"
  echo "$(stat -c %s "$out") $(sha256sum "$out" | cut -d' ' -f1)" > "$out.ok"
}

finish_extract() { # <file nén> <marker>
  cp "$1.ok" "$2"
  if (( DELETE )); then rm -f "$1"; echo "Đã xóa file nén $1"; fi
}

has() { [[ ",$COMPONENTS," == *",$1,"* ]]; }

check_components() { # <danh sách hợp lệ...>
  local c
  for c in ${COMPONENTS//,/ }; do
    [[ " $* " == *" $c "* ]] || die "component không hợp lệ: $c (chọn trong: $*)"
  done
}

mkdir -p "$DATA_ROOT"

case "$DATASET" in
athletepose3d)
  (( ACCEPT )) || die "Hãy đọc giấy phép tại https://github.com/calvinyeungck/AthletePose3D/tree/main/license. Nếu đồng ý, chạy lại với --accept-license."
  COMPONENTS="${COMPONENTS:-cam_param,pose_3d,data}"
  check_components cam_param pose_3d data pose_2d
  D="$DATA_ROOT/athletepose3d"; mkdir -p "$D/archives"
  gd() { echo "https://drive.usercontent.google.com/download?id=$1&export=download&confirm=t"; }
  # ID lấy từ thư mục Google Drive chính thức ngày 2026-12-31.
  # pose_3d.zip trên Drive đề ngày 11/07/2025, đúng bản sửa trong erratum 11/07/2025.
  if has cam_param; then fetch "$(gd 1C6ljWV5kJyTciIKNb0ZRre3f0cNh1Ll8)" "$D/cam_param.json" 0; fi
  for spec in pose_3d:1PQerwftEKoOwqG-dhvadz_gaGxZx0D2y:2 data:1xnQDxvTjS9D9eYJMWsizbsfHSvxTnCxp:35 pose_2d:13ISVY8G_NxrwLWFdxyTlOUhSyxVJsd93:29; do
    IFS=: read -r name id gb <<<"$spec"
    has "$name" || continue
    marker="$D/.$name.extracted"; zip="$D/archives/$name.zip"
    if [[ -f "$marker" ]]; then echo "BỎ QUA (đã giải nén): $name"; continue; fi
    fetch "$(gd "$id")" "$zip" "$gb"
    if (( EXTRACT )); then
      size=$(unzip -Zt "$zip" | awk '{print int($3/1073741824)+1}')
      need_gb "$size" "giải nén $name"
      unzip -oq "$zip" -d "$D/$name"
      finish_extract "$zip" "$marker"
    fi
  done
  ;;
fit3d)
  COMPONENTS="${COMPONENTS:-info,train,test}"
  check_components info train test
  [[ -n "$COOKIES" ]] || die "Fit3D cần tài khoản được IMAR duyệt. Đăng ký tại https://fit3d.imar.ro/user/register, đăng nhập, xuất cookie rồi truyền --cookies FILE."
  [[ -r "$COOKIES" ]] || die "không đọc được $COOKIES"
  case "$(realpath "$COOKIES")" in "$ROOT"/*) die "đặt file cookie ngoài repository để tránh commit nhầm" ;; esac
  [[ "$(stat -c %a "$COOKIES")" =~ 00$ ]] || die "file cookie đang mở cho người khác đọc. Chạy: chmod 600 '$COOKIES'"
  D="$DATA_ROOT/fit3d"; mkdir -p "$D/archives"
  B="https://fit3d.imar.ro/data"
  if has info; then
    fetch "$B/fit3d_info.json" "$D/fit3d_info.json" 0 -b "$COOKIES"
  fi
  for spec in test:2 train:18; do
    IFS=: read -r name gb <<<"$spec"
    has "$name" || continue
    marker="$D/.$name.extracted"; tgz="$D/archives/fit3d_$name.tar.gz"
    if [[ -f "$marker" ]]; then echo "BỎ QUA (đã giải nén): $name"; continue; fi
    fetch "$B/fit3d_$name.tar.gz" "$tgz" "$gb" -b "$COOKIES"
    if (( EXTRACT )); then
      need_gb "$gb" "giải nén $name"
      # Không giải nén tham số mesh SMPL-X/GHUM (benchmark chỉ cần video, khớp 3D, camera, rep).
      mkdir -p "$D/extracted"
      tar -xzf "$tgz" -C "$D/extracted" --no-same-owner --wildcards --exclude='*/smplx' --exclude='*/gpp'
      finish_extract "$tgz" "$marker"
    fi
  done
  ;;
-h|--help) usage ;;
*) usage; die "dataset không hợp lệ: $DATASET" ;;
esac

echo "Hoàn tất. Kiểm tra bằng: python3 scripts/verify_downloads.py"
