# Đánh giá pose cho khuỷu tay

So sánh MediaPipe Full, RTMPose-M và ViTPose-Base về góc khuỷu, ROM và số lần lặp. Cách lấy weights và dataset: [BENCHMARK_DATA.md](../docs/BENCHMARK_DATA.md).

## Cài đặt

Dùng môi trường riêng, không cài vào backend.

```bash
uv venv --python 3.11 ~/.venvs/physiolens-eval
uv pip install --python ~/.venvs/physiolens-eval/bin/python -r evaluation/requirements.txt
```

Máy có driver CUDA 12.4 thì cài `torch==2.5.1+cu124` và `torchvision==0.20.1+cu124` từ `https://download.pytorch.org/whl/cu124`.

## Chạy

```bash
PY=~/.venvs/physiolens-eval/bin/python
$PY evaluation/run_eval.py fit3d --limit 2 --max-frames 300   # thử nhanh
$PY evaluation/run_eval.py fit3d --actions '*curl*'           # chạy chính
$PY evaluation/run_eval.py athletepose3d --split test_set
$PY evaluation/run_eval.py video bai_tap.mp4                  # không nhãn, xuất overlay và CSV góc
$PY -m pytest evaluation/tests
```

Nếu `*curl*` không khớp bài nào, script in danh sách bài có trong dataset. Kết quả nằm trong `evaluation/outputs/results/<dataset>/`: `summary.md`, `summary.json`, `per_sequence.csv`. Dự đoán được cache, nên đổi `--threshold`, `--extended` hay `--flexed` không phải chạy lại model. Thư mục `outputs/` đã gitignore vì chứa dữ liệu dẫn xuất từ dataset.

## Cách đọc kết quả

- **GT 2D và GT 3D.** Sai số so với góc 2D là lỗi của model. Sai số so với góc 3D gồm cả phối cảnh. Báo cáo ghi riêng phần phối cảnh.
- **Khung hợp lệ.** Ngưỡng tin cậy của ba model không cùng thang đo. Dùng dòng "khung mọi model đều hợp lệ" để so sánh trực tiếp.
- **Hộp người.** Mặc định RTMPose và ViTPose nhận hộp từ ground truth, có lợi hơn thực tế. MediaPipe tự phát hiện người. Chạy thêm `--bbox mediapipe` để xem khi không có hộp chuẩn.
- **Đếm.** "Sai số đếm khi dùng góc GT" là lỗi của bộ đếm, không phải của model pose. Nếu số này cao, xem lại ngưỡng trước. Bài tập đổi tay luân phiên có thể khiến mỗi tay chỉ đạt khoảng một nửa số lần.
- **Chọn ngưỡng.** Không chỉnh ngưỡng trên chính các subject dùng để báo cáo. Dùng `--subjects` để tách.
- **Độ trễ.** Đo ở batch 1 trên máy chạy eval. MediaPipe chạy CPU, hai model kia chạy GPU nếu có. Số này không thay cho phép đo trên trình duyệt của máy demo.

## Mức độ kiểm chứng

- RTMPose được viết lại bằng PyTorch thuần để khỏi cài `mmcv`. Checkpoint nạp khớp toàn bộ tham số. Trên 1.063 người ở 400 ảnh COCO val2017 (hộp ground truth, không flip), AR đạt 0,787. MMPose công bố 0,795 trên toàn tập, có flip. ViTPose-Base đạt 0,807 trong cùng phép thử.
- Phép chiếu Fit3D cho kết quả trùng với code của IMAR.
- Luồng đọc hai dataset mới chạy trên dữ liệu tự tạo theo cấu trúc trong code của tác giả, **chưa chạy trên dataset thật**. Đặc biệt, định dạng `rep_ann.json` của Fit3D chưa có mô tả công khai. Code nhận danh sách mốc hoặc cặp [đầu, cuối] và báo lỗi với dạng khác. Khi có dữ liệu, đối chiếu số lần lặp với vài video trước khi tin kết quả.
