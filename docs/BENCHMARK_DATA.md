# Weights và dữ liệu benchmark

Trạng thái ngày 31/12/2026: đã tải và kiểm tra 3 model. **Chưa tải dataset nào**, vì cả hai cần người dùng tự đăng ký hoặc chấp nhận giấy phép và `/storage` chỉ còn khoảng 9 GB trống. Code đánh giá đã sẵn sàng nhưng chưa có kết quả trên dataset thật.

## Lệnh

```bash
bash scripts/download_models.sh
bash scripts/download_datasets.sh athletepose3d --accept-license
bash scripts/download_datasets.sh fit3d --cookies ~/fit3d-cookies.txt
python3 scripts/verify_downloads.py          # 0 = đủ, 1 = có lỗi, 2 = còn mục chưa tải
```

Các script tải tiếp từ file `.part` và bỏ qua file hợp lệ. `PHYSIOLENS_DATA_ROOT` đổi nơi lưu dataset, dùng chung cho script tải và script kiểm tra. `weights/` và `datasets/raw/` đã được gitignore.

## Models

| Model | Phiên bản | Nguồn | License |
| --- | --- | --- | --- |
| MediaPipe Full | `pose_landmarker_full`, float16, phiên bản 1 | [Google Storage](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task) | Apache-2.0 theo [model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf) |
| RTMPose-M | `rtmpose-m_simcc-coco_pt-aic-coco_420e-256x192-d8dd5ca4_20230127`, config từ MMPose `v1.3.2` | [OpenMMLab](https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/rtmpose-m_simcc-coco_pt-aic-coco_420e-256x192-d8dd5ca4_20230127.pth) | Mã nguồn MMPose: Apache-2.0 |
| ViTPose-Base | revision `a93ac0c67e0b7e2c55287d21d4c460c8f3c54d45` | [Hugging Face](https://huggingface.co/usyd-community/vitpose-base-simple) | Apache-2.0 |

Kích thước và SHA-256 từng file nằm trong `scripts/download_models.sh`, kèm ghi chú checksum nào do nhà phát hành công bố.

**Checksum RTMPose.** SHA-256 của file bắt đầu bằng `929f00f2`, khác hậu tố `d8dd5ca4` trong tên. File khớp MD5 mà máy chủ OpenMMLab công bố, nên không hỏng khi tải. Ba checkpoint khác cùng đợt phát hành cũng lệch theo cách này. Nhiều khả năng OpenMMLab đã lưu lại file, nhưng chưa có xác nhận chính thức.

**Độ chính xác công bố.** Checkpoint RTMPose này đạt AP 0,746 trên COCO. Con số 75,3 trong README của RTMPose thuộc checkpoint khác (`63eb25f7`).

### Detector

RTMPose và ViTPose là mô hình top-down, cần bounding box người trước khi chạy. MediaPipe đã có sẵn bước phát hiện người.

- Detector đi kèm RTMPose: RTMDet-m person, đầu vào 640×640, AP 62,5 theo README của RTMPose. Config đã có tại `weights/rtmpose/detector/`.
- Weights detector (99 MB) chưa tải vì nằm ngoài 3 model được yêu cầu. Tải bằng `bash scripts/download_models.sh --with-detector`.
- Config detector kế thừa `mmdet::rtmdet/...`, nên chạy RTMDet cần môi trường riêng có `mmdet` và `mmcv`. Code trong `evaluation/` không cần chúng: hộp người lấy từ ground truth hoặc từ MediaPipe.
- Dùng cùng một nguồn bounding box cho RTMPose và ViTPose để so sánh công bằng.

## Datasets

| | Fit3D | AthletePose3D |
| --- | --- | --- |
| Nội dung | 47 bài tập thể hình, 611 lượt quay | 12 động tác: chạy, điền kinh ném đẩy, trượt băng |
| Người | Train 8, test 3 | 8 vận động viên |
| Video | 4 góc quay, 900×900, 50 fps | Chủ yếu 1920×1080; chạy 120 fps, còn lại 60 fps |
| Ground truth 3D | 25 khớp, Vicon có marker | 55 hoặc 86 điểm, kèm bản 17 khớp H3.6M |
| Ground truth 2D | Tự chiếu từ 3D bằng tham số camera | Có sẵn định dạng COCO |
| Camera | Intrinsics và extrinsics | `cam_param.json` |
| Số lần lặp | Khoảng thời gian của từng lần lặp | Không thấy trong tài liệu |
| Split | Train/test; ground truth của test không phát hành | Train/valid/test 60/20/20, có ground truth cho test |
| Phiên bản | Trang tải không ghi số phiên bản | `pose_3d.zip` ngày 11/07/2025, bản sửa theo erratum cùng ngày |
| License | Nghiên cứu, giáo dục, nghệ thuật phi thương mại; cấm phân phối lại | Nghiên cứu khoa học phi thương mại; cấm phân phối lại |

Nguồn: [Fit3D](https://fit3d.imar.ro/fit3d), [công cụ của IMAR](https://github.com/sminchisescu-research/imar_vision_datasets_tools), [AthletePose3D](https://github.com/calvinyeungck/AthletePose3D), [bài báo AthletePose3D v3](https://arxiv.org/abs/2503.07499v3).

Cả hai giấy phép cấm dùng cho sản phẩm hoặc dịch vụ thương mại. Khi báo cáo kết quả cần trích dẫn bài báo tương ứng. Không đưa video hay annotation vào repo, slide công khai hoặc gói demo.

### Các bước cần người dùng thực hiện

**Fit3D**

1. Đăng ký tại <https://fit3d.imar.ro/user/register> bằng email học thuật. Email không thuộc trường hoặc viện sẽ không được duyệt.
2. Điền tên, đơn vị, trang web học thuật, loại vị trí và đồng ý điều khoản. Chờ email chứa liên kết đăng nhập, kiểm tra cả thư rác nếu quá 24 giờ.
3. Đăng nhập, xuất cookie của `fit3d.imar.ro` theo định dạng Netscape ra một file ngoài repo, rồi chạy `chmod 600` cho file đó.
4. Chạy lệnh tải ở trên.

Script chưa được thử với phiên đăng nhập Fit3D thật. Nếu cookie không dùng được, tải bằng trình duyệt rồi đặt `fit3d_train.tar.gz` và `fit3d_test.tar.gz` vào `datasets/raw/fit3d/archives/`, `fit3d_info.json` vào `datasets/raw/fit3d/`. Script vẫn cần `--cookies` khi chạy lại, nhưng sẽ bỏ qua phần tải và chỉ giải nén.

**AthletePose3D**

1. Đọc [giấy phép](https://github.com/calvinyeungck/AthletePose3D/tree/main/license). Không cần tài khoản, nhưng tải dữ liệu đồng nghĩa với chấp nhận giấy phép.
2. Nếu đồng ý, chạy lệnh tải với `--accept-license`. Google Drive có thể tạm chặn do hết quota; script sẽ báo và có thể chạy lại sau.

### Dung lượng

| Thành phần | File nén | Mặc định |
| --- | --- | --- |
| AthletePose3D `data.zip` (video, keypoint, metadata, split) | 35 GB | Có |
| AthletePose3D `pose_3d.zip` | 1,4 GB | Có |
| AthletePose3D `pose_2d.zip` (ảnh, annotation COCO, kết quả detector) | 29 GB | Không |
| Fit3D train | 18 GB | Có |
| Fit3D test | 1,4 GB | Có |

Lúc giải nén cần chỗ cho cả file nén lẫn dữ liệu bung ra: ước tính khoảng 75 GB cho AthletePose3D và 40 GB cho Fit3D. Sau khi xóa file nén (`--delete-archives`) còn khoảng 55–60 GB cho cả hai. Script dừng trước khi tải nếu không đủ chỗ.

Tham số mesh SMPL-X và GHUM của Fit3D nằm chung trong file nén nên vẫn được tải, nhưng không được giải nén.

### Cấu trúc sau khi tải

```text
datasets/raw/
├── athletepose3d/
│   ├── archives/
│   ├── cam_param.json
│   ├── data/          # train_set, valid_set, test_set
│   └── pose_3d/       # train.pkl, valid.pkl
└── fit3d/
    ├── archives/
    ├── fit3d_info.json
    └── extracted/     # train, test
```

`verify_downloads.py` kiểm tra file nén, video, annotation đi kèm từng video, camera và rep annotation. Script không mở file `.pkl`, vì đọc pickle có thể chạy mã lạ.

## Hướng benchmark

Code đánh giá: [evaluation/README.md](../evaluation/README.md).

> Phần yêu cầu gốc về metric bị cắt giữa chừng. Danh sách dưới đây suy ra từ mục tiêu trong `overview.md` và cần được nhóm xác nhận.

| Metric | Fit3D | AthletePose3D |
| --- | --- | --- |
| PCK/PDJ 2D ở vai, khuỷu, cổ tay | Được, sau khi chiếu 3D sang 2D | Được, dùng file `_coco.npy` |
| MPJPE, P-MPJPE 3D | Chỉ cho MediaPipe (world landmarks) hoặc khi có thêm bước nâng 2D lên 3D | Như Fit3D |
| MAE, RMSE góc khuỷu | Phù hợp nhất | Được, nhưng chuyển động nhanh và khác bài phục hồi |
| Sai số ROM | Được, tính theo từng lần lặp | Chỉ theo cả đoạn quay |
| Sai số đếm số lần lặp | Được, có khoảng thời gian từng lần | Không |
| Tỷ lệ khung hợp lệ, độ ổn định khi mất theo dõi | Được | Được, phù hợp để thử chuyển động nhanh |
| FPS, độ trễ | Chỉ dùng làm video đầu vào; phải đo trên thiết bị demo | Như Fit3D |

**Fit3D nên là dataset chính.** Dữ liệu có bài tập lặp lại, góc 3D từ Vicon và nhãn từng lần lặp. AthletePose3D dùng để thử độ bền với chuyển động nhanh. Danh sách bài tập gập khuỷu cụ thể của Fit3D cần lấy từ `fit3d_info.json` sau khi tải.

Các điểm cần giữ thống nhất khi đánh giá:

- **Split.** Test của Fit3D không có ground truth, nên đánh giá trên tập train. Điều này hợp lệ khi không tinh chỉnh model hay ngưỡng trên chính các subject đó. Nếu cần chỉnh bộ lọc hoặc ngưỡng đếm, tách subject riêng cho việc này. Với AthletePose3D, dùng `test_set`.
- **Góc tham chiếu.** Góc 2D trên ảnh khác góc 3D khi cánh tay lệch khỏi mặt phẳng ảnh. Báo riêng sai số so với góc 2D chiếu từ ground truth (lỗi của model) và so với góc 3D (gồm cả lỗi do phối cảnh). Báo theo từng góc quay.
- **Quy ước góc.** Tính góc trong tại khuỷu từ vai, khuỷu, cổ tay cho cả ground truth và dự đoán. Đổi sang quy ước lâm sàng ở bước cuối.
- **Khớp.** COCO: vai 5/6, khuỷu 7/8, cổ tay 9/10 (trái/phải). MediaPipe: 11/12, 13/14, 15/16. H3.6M trong AthletePose3D: tay trái 11–13, tay phải 14–16. Điểm vai của marker và của COCO không trùng hẳn nhau, nên có sai lệch hệ thống.
- **Mẫu bị từ chối.** Báo sai số góc kèm tỷ lệ khung hợp lệ. Nếu không, model bỏ qua nhiều khung khó sẽ trông tốt hơn thực tế.
- **Mục tiêu nội bộ.** MAE ≤5°, RMSE ≤8°, sai lệch ≤1 lần/phiên. Kết quả trên hai dataset này không phải kiểm định lâm sàng.
