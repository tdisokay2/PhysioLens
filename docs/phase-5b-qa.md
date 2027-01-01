# Nghiệm thu Phase 5B

Nhánh `feature/phase-5b-ai-integration-qa` bắt đầu từ `592fbe3a7f664d1a2489d7cd3b63ccfcbe2f8de7`, sau `origin/main` (`846ee0ebabdc622af1511e9a4321e14379830cc6`). Lượt đối chiếu bổ sung với gói khảo sát bắt đầu từ bản tích hợp `90cae900202fa4b509608572b3560fa3af067827`.

## Phạm vi đã tích hợp

- MediaPipe Pose Landmarker Full chạy trong Web Worker. Bên đo là bên giải phẫu của người tập. Khuỷu duỗi thẳng là 0°. Góc vai được đo tương đối với thân. Mất tracking ghi mẫu lỗi với góc rỗng. Camera, Worker và bitmap có vòng đời riêng và khung hình chỉ được xử lý trong trình duyệt.
- API lưu mẫu camera theo lô trong một giao dịch SQLite. Mỗi timestamp là mili giây từ lúc bắt đầu nhận khung cho phiên. Camera gửi số đếm tích lũy. Backend tính ROM từ cực trị hợp lệ, bỏ mẫu bù trừ, và lấy số lần lặp cao nhất từ mẫu hợp lệ. Dữ liệu camera có nguồn `camera` và `is_synthetic=false` trên hồ sơ giả lập. Dữ liệu mock giữ nguồn `mock` và `is_synthetic=true`.
- Khi mất phản hồi, trình duyệt thử lại đúng lô camera một lần. Backend trả lại mẫu đã lưu cho lô trùng khớp hoàn toàn, từ chối mẫu xung đột và giữ nguyên cả lô khi có lỗi. Chi tiết phiên đang diễn ra cho phép mở lại để xác minh và hoàn tất phần đã lưu.
- CSV gồm mã phiên, mã và tên động tác, bên, nguồn, cờ giả lập của phiên và mẫu, timestamp, góc, ROM tại thời điểm đo, số lần lặp, trạng thái, lý do lỗi, độ tin cậy và trường bù trừ. Tệp dùng UTF-8 có BOM và giữ độ chính xác đã lưu. Mẫu lỗi để trống góc. Phiên rỗng có một dòng thông tin phiên. Ô văn bản có thể bị hiểu là công thức được thêm dấu nháy đơn.
- Với xác thực bật, proxy kiểm tra mật khẩu chung và gắn khóa API phía máy chủ. `/health` trên API trả trạng thái công khai. Mẫu đo, hồ sơ và CSV thuộc API được bảo vệ. Các phản hồi API và trang qua mật khẩu yêu cầu trình duyệt tránh lưu cache. Mật khẩu chung chưa cung cấp quyền theo vai trò hay danh tính người duyệt.

## Kiểm thử và Docker

| Lệnh | Nhánh camera gốc | Bản tích hợp |
|---|---|---|
| Backend `python -m pytest -v` (Python 3.13.17) | 76 qua | 80 qua |
| Backend `python -m ruff check .` | Qua | Qua |
| Frontend `npm ci` (Node 24.14.0) | Qua | Qua |
| Frontend `npm run lint` | Qua | Qua |
| Frontend `npm test` | 21 qua | 23 qua |
| Frontend `npm run build` | Qua | Qua |
| Frontend `npm run test:e2e` | 20 qua, 0 lỗi, 1 bỏ qua | 21 qua, 0 lỗi, 1 bỏ qua |
| `python -m pytest -q evaluation/tests` | 12 qua | 12 qua |

Kiểm thử backend bao gồm khởi tạo SQLite rỗng, nâng cấp schema từ bản cũ, seed lặp lại, giao dịch lô, tổng kết và tách nguồn camera/mock. Playwright dùng camera giả lập Chromium với MediaPipe thật để kiểm tra ghi mẫu mất tracking, tải CSV, ngắt camera và gửi lại lô sau khi mất phản hồi. Ca `pose-video.spec.ts` **SKIPPED** vì chưa đặt `PHYSIOLENS_POSE_VIDEO`. Khung benchmark được kiểm thử bằng dữ liệu tự tạo.

Trên Docker Desktop Windows, `docker compose config -q`, `docker compose up --build -d --force-recreate --wait` và `docker compose ps` chạy thành công. Backend khỏe ở cổng 8000 và frontend chạy ở cổng 3000. `GET /health`, `GET /api/v1/dashboard/counts` ở cả hai cổng và `HEAD /` ở cổng 3000 trả 200. Cùng volume có 16 hồ sơ, 3 động tác, 246 phiên mock đã hoàn tất và 19.730 mẫu trước và sau khi tái tạo container. SQLite schema 1 trả `quick_check=ok` và không có lỗi khóa ngoại. Tải CSV qua proxy trả HTTP 200 cùng UTF-8 BOM, tên tệp tải xuống và `Cache-Control: private, no-store`.

Cặp container xác thực riêng trả 401 khi truy cập hồ sơ hoặc CSV thiếu thông tin xác thực, 200 cho health và model công khai, và 200 cho API hồ sơ qua proxy khi đăng nhập. Kiểm tra này chạy cục bộ với cấu hình xác thực triển khai và SQLite tạm.

## Đối chiếu bổ sung với gói khảo sát E08

Bản cập nhật sau đối chiếu dừng phiên khi người đo báo đau từ form, đưa cảnh báo đã lưu vào hàng chờ trước khi hoàn tất, giữ hai lý do khi có bằng chứng đau và vượt giới hạn, và đưa trạng thái duyệt vào CSV. Đã truy vết sáu ca giả lập, trong đó ca 04 dùng động tác vai được hỗ trợ để kiểm tra chất lượng và kiểm tra riêng gối nằm ngoài MVP. Lệnh thoại của ca 06 vẫn mở.

Lượt chạy bổ sung có **83 pytest qua, 23 unit test frontend qua và 22 Playwright qua**, cùng 0 lỗi Playwright và 1 ca video thật bỏ qua do chưa cấu hình `PHYSIOLENS_POSE_VIDEO`. Ruff, Biome, production build và Docker Compose Windows đều qua. Docker được kiểm tra lại qua health và dashboard từ proxy. Các con số trong bảng phía trên thuộc lượt tích hợp ban đầu.

**Kết luận lượt đối chiếu khảo sát** · PASS cho tích hợp tự động trong phạm vi demo. Lệnh thoại, thẩm định ngưỡng, câu hướng dẫn, trách nhiệm nhận cảnh báo, phân quyền và đo hiệu quả đầu–cuối còn mở. Phạm vi demo giữ hồ sơ giả lập.

[Ma trận yêu cầu](survey-requirements-matrix.md) · [Phân tích khoảng cách](survey-gap-analysis.md) · [Checklist nghiệm thu khảo sát](survey-acceptance-checklist.md)

## Nghiệm thu cuối và chuẩn bị merge

Bản được rà soát bắt đầu tại `013b069fa85d61f3aeb3c23a97fcfca498851704`. Sáu ca hồi quy mới chạy hai yêu cầu HTTP đồng thời trên SQLite tạm. Bộ test giữ giao dịch đầu ngay sau `BEGIN IMMEDIATE` cho đến khi yêu cầu thứ hai đi tới bước xin khóa. Thứ tự của hai yêu cầu được kiểm soát mà không cần chèn thời gian chờ cố định.

| Tình huống | Kết quả |
|---|---|
| Hai lô camera giống nhau | Cả hai trả 201 và cùng ID mẫu. SQLite chỉ có một lô |
| Hai lô camera chồng timestamp | Lô đầu trả 201. Lô xung đột trả 409 và không có mẫu nào của lô đó được ghi một phần |
| Ghi lô camera đồng thời với hoàn tất, kiểm tra cả hai thứ tự | Nếu ghi trước, tổng kết chứa đủ mẫu mới. Nếu hoàn tất trước, lô đến sau trả 409. Góc min/max, ROM và số lần lặp khớp dữ liệu đã lưu |
| Gửi cảnh báo đồng thời với hoàn tất, kiểm tra cả hai thứ tự | Nếu cảnh báo ghi trước, tổng kết giữ sự kiện và trạng thái đau. Nếu hoàn tất trước, cảnh báo trả 409 và bản tổng kết không đổi |

Sau hoàn tất, yêu cầu ghi mẫu bổ sung bị từ chối. Các ca retry camera, luồng mock, và bộ test quyền riêng tư/CSV vẫn qua. Lượt nghiệm thu chỉ bổ sung kiểm thử và tài liệu cho bản đã được rà soát.

| Kiểm tra cuối | Kết quả |
|---|---|
| `python -m pytest -v` trên Python 3.13 | 89 qua, 0 lỗi |
| `python -m ruff check .` | Qua |
| `npm run lint`, `npm test`, `npm run build` | Qua, 23 unit test |
| `npm run test:e2e` | 22 qua, 0 lỗi, 1 bỏ qua |

Playwright bỏ qua `pose-video.spec.ts` vì thiếu `PHYSIOLENS_POSE_VIDEO`. Kết quả webcam thủ công do Dương xác nhận được ghi ở mục riêng bên dưới. Thẩm định độ chính xác góc/ROM, số lần lặp và độ tin cậy trên dữ liệu đối chiếu vẫn thuộc Huy. Lượt này không tạo số liệu benchmark MediaPipe, RTMPose hoặc ViTPose.

Docker Compose dựng lại thành công trên Windows. Backend ở cổng 8000 trả `health=ok`. Cả hai đường dashboard ở cổng 8000 và qua frontend cổng 3000 trả cùng số lượng, gồm 247 phiên hoàn tất và 19.947 mẫu. Frontend trả HTTP 200. Volume SQLite hiện có được giữ nguyên.

Rà soát diff và lịch sử với `origin/main` ở `846ee0e` xác nhận lịch sử commit camera của Huy được giữ. Nhánh bài tập tại nhà vẫn tách riêng. Kiểm tra Git không phát hiện tệp thuộc các nhóm dữ liệu, bản ghi, trọng số mô hình, tài liệu khảo sát gốc hoặc mẫu bí mật đã rà soát.

**Kết luận nghiệm thu cuối · PASS cho Phase 5B trong phạm vi demo.** Đề xuất merge `feature/phase-5b-ai-integration-qa` vào `main` sau khi Dương duyệt commit và PR.

## Checklist webcam cho Dương

### Kết quả Dương xác nhận trong lượt nghiệm thu cuối

| Hạng mục | Kết quả thực tế |
|---|---|
| Luồng đo bằng webcam vật lý | Đã chạy. Dương ghi nhận hoạt động ổn định |
| Lưu và mở lại phiên camera | Đạt. Phiên đã lưu vẫn mở được sau khi tải lại trang |
| Tải và mở CSV từ phiên camera | Đạt |
| Thiết bị, trình duyệt, ID phiên và kiểm tra chi tiết từng tình huống an toàn | Chưa được cung cấp trong báo cáo nghiệm thu |

Kết quả trên do Dương xác nhận thủ công. Các dòng checklist bên dưới còn để trống khi chưa có kết quả riêng cho toàn bộ các bước trong dòng.

Dùng hồ sơ demo giả lập và trình duyệt trên máy demo. Ghi lại trình duyệt, loại webcam, tư thế, bên tay, ID phiên và kết quả từng bước. Video đối chiếu cần được phép sử dụng và lưu cục bộ.

- [ ] Mở frontend. Chọn nguồn **Camera**, bật webcam và chờ bộ nhận diện sẵn sàng. Thử từ chối quyền một lần, cấp lại và kiểm tra bật lại được.
- [ ] Chọn bệnh nhân giả lập, **Gập khuỷu tay** và bên giải phẫu cần đo. Bắt đầu phiên camera.
- [ ] Thực hiện vài lần gập-duỗi có kiểm soát. Kiểm tra góc, ROM, số lần lặp tăng dần và góc gần 0° khi tay duỗi. Lặp lại với bên còn lại.
- [ ] Che một landmark cần thiết trong hơn 500 ms. Kiểm tra giao diện báo mất theo dõi và góc trống. Bỏ vật che, đưa tay về tư thế đầu, xác nhận tracking trở lại và chu kỳ dở không được đếm.
- [ ] Dừng và hoàn tất. Mở phiên đã lưu. Đối chiếu ROM với góc hợp lệ lớn nhất trừ nhỏ nhất trong các mẫu không bù trừ. Đối chiếu số lần lặp với giá trị tích lũy lớn nhất trong mẫu hợp lệ.
- [ ] Chọn **Xuất CSV**. Mở bằng Excel hoặc trình đọc CSV. Kiểm tra tiếng Việt, bên đo, thứ tự timestamp, góc lỗi trống, góc 0° và nhãn `camera,false`. Tải lại trang và xác nhận phiên vẫn còn.
- [ ] Kiểm tra ngắt camera hoặc mất mạng giữa phiên, mở lại phiên từ lịch sử và hoàn tất phần đã lưu. Tắt camera hoặc rời trang và kiểm tra đèn camera tắt.
- [ ] Chạy một phiên mock đến khi hoàn tất. Kiểm tra lịch sử, biểu đồ tiến độ hồ sơ và CSV có nguồn `mock` cùng cờ `true`.

## Xác nhận AI và lâm sàng

Huy đối chiếu góc/ROM và đếm lần lặp với dữ liệu chuẩn ở cả hai bên cơ thể, kiểm tra góc gần 0°, bù trừ, góc lệch camera và chu kỳ bị gián đoạn. Đo FPS, độ trễ và tỷ lệ khung hợp lệ trên máy demo, ghi rõ camera, trình duyệt, ánh sáng, khoảng cách và cấu hình máy. Phần benchmark MediaPipe, RTMPose và ViTPose với dữ liệu được phép sử dụng vẫn thuộc Huy. Kết quả kiểm thử giả lập và webcam cần báo cáo riêng. Phase 5B không bổ sung số liệu benchmark từ video thật.

Cần Huy và khoa xác nhận ngưỡng lệch mặt phẳng, độ tin cậy, bù trừ, quy ước góc duỗi và việc dùng cùng ngưỡng đếm chu kỳ cho động tác vai. Độ tin cậy tổng hợp tính trên các mẫu hợp lệ đã lấy theo khoảng thời gian, có giữ cực trị và chuyển trạng thái. Cần đánh giá độ đại diện của chỉ số này trước khi dùng để diễn giải lâm sàng. Các ngưỡng phân loại và chuyển duyệt vẫn là đề xuất.

## Khuyến nghị riêng cho bài tập tại nhà

`aaec26211fd35cd545630b1de997c8c1c986f4e9` thêm một commit trên nhánh camera. Nó bổ sung migration SQLite v2, đơn tập, link theo token, tiến độ, ghi phiên theo đơn và giữ đơn khi gặp sự kiện đau hoặc vượt giới hạn. Các API có kiểm tra quyền sở hữu phiên theo đơn. Toàn bộ 15 ca trong `tests/test_exercise_plans.py` qua trên nhánh riêng, bao gồm quyền sở hữu, xoay link, hết hạn, giữ đơn và nâng cấp schema. Giữ extension ngoài đợt merge MVP này.

- **Cao.** Áp dụng hạn token nhất quán cho trang kế hoạch, đọc kết quả và ghi mẫu. Hiện quyền trên phiên chỉ kiểm tra đơn sở hữu phiên. Chốt cửa sổ thời gian giới hạn cho phiên đang mở gửi cảnh báo và hoàn tất sau khi đơn hết hạn hoặc dừng. Test cả trường hợp đã hoàn tất rồi mới hết hạn và trường hợp xoay link giữa buổi.
- **Cao.** Thu hẹp DTO công khai cho phiên tại nhà. Hiện API trả `SessionResponse` chung, gồm `patient_id` và dữ liệu đánh giá. Dùng mô hình trả về tối thiểu, kiểm soát cache và che token trong log backend, proxy và nền tảng triển khai. Trang home đã có `Referrer-Policy: no-referrer` và `noindex`. Xác nhận danh tính người kê và duyệt trước khi mở cho hồ sơ thật.
- **Cao.** Chốt cách phân biệt phiên đang chạy với phiên bỏ dở. Mỗi lần bắt đầu hiện có thể đóng phiên còn mở rồi nhả khóa trước khi tạo bản ghi mới. Kiểm tra hai tab, hai lần nhấn bắt đầu và cảnh báo đến trong lúc đổi trạng thái. Chốt thời hạn bỏ dở và đảm bảo kiểm tra trạng thái/tạo phiên nguyên tử.
- **Trung bình.** Khi tích hợp lại, giữ retry lô camera, chính sách `no-store` và CSV trong API quản trị. Kiểm thử nâng cấp từ cả schema 0 và 1, bảo toàn dữ liệu, ma trận xác thực qua proxy, và kết quả hold khi ghi đồng thời. Backend v1 chủ động từ chối mở tệp đã nâng lên v2, nên kiểm tra quy trình sao lưu và rollback trước triển khai.
