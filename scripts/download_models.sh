#!/usr/bin/env bash
# Download the pretrained pose models used by the PhysioLens benchmark.
#
#   scripts/download_models.sh                  # MediaPipe Full, RTMPose-M, ViTPose-Base
#   scripts/download_models.sh --with-detector  # also RTMDet-m person (~95 MiB)
#
# Safe to re-run: valid files are skipped and partial downloads (.part) resume.
# WEIGHTS_DIR overrides the destination (default: <repo>/weights).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEIGHTS_DIR="${WEIGHTS_DIR:-$ROOT/weights}"
MARGIN_BYTES=$((1024 * 1024 * 1024))   # keep at least 1 GiB free after downloading
WITH_DETECTOR=0

for arg in "$@"; do
  case "$arg" in
    --with-detector) WITH_DETECTOR=1 ;;
    -h|--help) sed -n '2,8s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

MMPOSE=https://raw.githubusercontent.com/open-mmlab/mmpose/v1.3.2
OPENMMLAB=https://download.openmmlab.com/mmpose/v1/projects
VITPOSE=https://huggingface.co/usyd-community/vitpose-base-simple/resolve/a93ac0c67e0b7e2c55287d21d4c460c8f3c54d45

# One entry per file: "path|bytes|sha256|md5 or -|url"
#
# Checksum provenance
#   PUBLISHER  value published by the source (HTTP header or Hub LFS metadata)
#   PINNED     sha256 computed locally from the first download; it detects later
#              changes or corruption but does not independently prove origin
FILES=(
  # md5 PUBLISHER (x-goog-hash); sha256 PINNED
  "mediapipe/pose_landmarker_full.task|9398198|5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1|83879689d373d143be094c972355e48e|https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task"

  # md5 PUBLISHER (Content-MD5 header); sha256 PINNED.
  # NOTE: the sha256 does NOT start with the "d8dd5ca4" in the filename, although
  # OpenMMLab normally puts the hash prefix there. Three other checkpoints of the
  # same release (objects re-uploaded 2023-04-18) mismatch in the same way.
  "rtmpose/rtmpose-m_simcc-coco_pt-aic-coco_420e-256x192-d8dd5ca4_20230127.pth|54535816|929f00f2d84764aa0297decf13a84556642e43cbf5fca8cfb16e7326d92dfd97|b498ff40dc64220592b3ec9736cfa26e|$OPENMMLAB/rtmposev1/rtmpose-m_simcc-coco_pt-aic-coco_420e-256x192-d8dd5ca4_20230127.pth"

  # sha256 PINNED; source fixed by the mmpose tag v1.3.2. The tree is kept so that
  # _base_ = ['../../../_base_/default_runtime.py'] resolves.
  "rtmpose/configs/body_2d_keypoint/rtmpose/coco/rtmpose-m_8xb256-420e_coco-256x192.py|6690|f27da50a81c3d3b5c426262118b9a030d15c9dbddccda7100b8cc0bcd07f6fff|-|$MMPOSE/configs/body_2d_keypoint/rtmpose/coco/rtmpose-m_8xb256-420e_coco-256x192.py"
  "rtmpose/configs/_base_/default_runtime.py|1431|bb7df18270b1ca337192faae7a416b2dea23b45e798e832caab5781f41189d06|-|$MMPOSE/configs/_base_/default_runtime.py"
  # Detector config only. Its _base_ (mmdet::rtmdet/...) needs mmdet installed.
  "rtmpose/detector/rtmdet_m_640-8xb32_coco-person.py|716|88d8a48731ce40e7315304fddfd81f268d0dfb1ec9263b2874e03efb451db2dc|-|$MMPOSE/projects/rtmpose/rtmdet/person/rtmdet_m_640-8xb32_coco-person.py"

  # sha256 PUBLISHER (Hub LFS metadata)
  "vitpose/model.safetensors|343673076|85375373893ddd3641f3912821073e53f5435f9e966e1dca59d004454bfe4fdf|-|$VITPOSE/model.safetensors"
  # sha256 PINNED; first download matched the git blob ids published by the Hub
  "vitpose/config.json|1798|72fc2f0fc29eef43e87aa0ddd4c1269c5226ae157a99d0057019dd40129fed7c|-|$VITPOSE/config.json"
  "vitpose/preprocessor_config.json|363|9b11cadc98c30b968a70cc1658ce1fbd74b721b0f21402a2ff8bc1dc9d1474a0|-|$VITPOSE/preprocessor_config.json"
  "vitpose/README.md|11366|5e5c36e4905746e856f2913910fcfe4cb3965e771857154e7075c3d06e6bf98e|-|$VITPOSE/README.md"
)

if (( WITH_DETECTOR )); then
  # size and md5 PUBLISHER (Content-Length and ETag headers); no sha256 pinned
  # because this file has not been downloaded and checked yet.
  FILES+=("rtmpose/detector/rtmdet_m_8xb32-100e_coco-obj365-person-235e8209.pth|99021988|-|c544e7781ef288810399d1f6ab8ac9b3|$OPENMMLAB/rtmpose/rtmdet_m_8xb32-100e_coco-obj365-person-235e8209.pth")
fi

size_of() { if [[ -f "$1" ]]; then stat -c %s "$1"; else echo 0; fi; }

# verify FILE BYTES SHA256 MD5
verify() {
  [[ -f "$1" ]] || return 1
  [[ "$(size_of "$1")" == "$2" ]] || return 1
  [[ "$3" == - || "$(sha256sum "$1" | cut -d' ' -f1)" == "$3" ]] || return 1
  [[ "$4" == - || "$(md5sum "$1" | cut -d' ' -f1)" == "$4" ]] || return 1
}

fetch() {
  curl -fL --retry 5 --retry-delay 3 --connect-timeout 30 \
    --speed-limit 1024 --speed-time 60 -sS "$@"
}

todo=()
need=0
for entry in "${FILES[@]}"; do
  IFS='|' read -r path bytes sha md5 _ <<<"$entry"
  if verify "$WEIGHTS_DIR/$path" "$bytes" "$sha" "$md5"; then
    echo "skip   $path (valid)"
    continue
  fi
  todo+=("$entry")
  have="$(size_of "$WEIGHTS_DIR/$path.part")"
  if (( have < bytes )); then need=$((need + bytes - have)); fi
done

if (( ${#todo[@]} == 0 )); then
  echo "All files present and valid in $WEIGHTS_DIR"
  exit 0
fi

mkdir -p "$WEIGHTS_DIR"
free="$(df -PB1 "$WEIGHTS_DIR" | awk 'NR==2 {print $4}')"
if (( free < need + MARGIN_BYTES )); then
  echo "Not enough disk space: need $need bytes plus $MARGIN_BYTES margin, have $free" >&2
  exit 1
fi

failed=0
for entry in "${todo[@]}"; do
  IFS='|' read -r path bytes sha md5 url <<<"$entry"
  dest="$WEIGHTS_DIR/$path"
  part="$dest.part"
  mkdir -p "$(dirname "$dest")"
  if [[ -f "$dest" ]]; then
    echo "bad    $path exists but fails verification, downloading again"
  fi

  have="$(size_of "$part")"
  if (( have > bytes )); then rm -f "$part"; have=0; fi
  if (( have < bytes )); then
    if (( have > 0 )); then
      echo "resume $path from byte $have of $bytes"
    else
      echo "get    $path ($bytes bytes)"
    fi
    if ! fetch -C - -o "$part" "$url"; then
      echo "FAIL   $path: download error, partial file kept for resume" >&2
      failed=1
      continue
    fi
  fi

  if verify "$part" "$bytes" "$sha" "$md5"; then
    mv -f "$part" "$dest"
    echo "ok     $path"
  else
    rm -f "$part" "$dest"
    echo "FAIL   $path: size or checksum mismatch, file removed" >&2
    failed=1
  fi
done

if (( failed )); then exit 1; fi
echo "Done: $WEIGHTS_DIR"
