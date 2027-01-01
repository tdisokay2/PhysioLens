# Phân tích khoảng cách với yêu cầu khảo sát E08

Đã đọc đủ README và bốn tệp đánh số của gói khảo sát. Trong workspace Windows, năm tệp nằm ở thư mục `K5OCP12_E08` cùng cấp với repo. Ma trận dẫn nguồn theo số tệp và mục. Sáu ca JSON đều là tình huống giả lập để kiểm tra quy tắc và đường đi dữ liệu. Thời gian hiện trường ở tài liệu 01 là dữ liệu bối cảnh với nhiều giá trị ước lượng. Dùng phép đo quy trình riêng để đánh giá hiệu quả tại khoa.

## So sánh các nhánh

| Nhánh | Đáp ứng hiện hữu | Khoảng cách chính |
|---|---|---|
| `main` · `846ee0e` | Hồ sơ giả lập, mock, SQLite, lịch sử, tổng kết, xem trước camera và quản lý vòng đời stream | Webcam chưa ghi phép đo AI. Chưa có dải lâm sàng, sự kiện an toàn, review hoặc kế hoạch tại nhà |
| `feature/camera-ai-clinical-rules` · `592fbe3` | MediaPipe Worker, ghi mẫu camera, phân loại gấp/duỗi khuỷu và gấp/dạng vai, phát hiện bù trừ, nút dừng/đau, hàng chờ và append-only audit | Câu trả lời “Có” ở mục đau chưa dừng phiên, sự kiện đã ghi chưa xuất hiện trước lúc hoàn tất, thiếu nhận thoại và danh tính người duyệt |
| `feature/home-exercise-plan` · `aaec262` | Kế thừa nhánh camera, thêm đơn, tiến độ, phiên theo đơn và giữ đơn khi có đau/vượt giới hạn chưa duyệt, migration v2 | Giữ các lỗi luồng phòng khám từ nhánh camera. Token/phạm vi dữ liệu, đồng thời hóa bắt đầu phiên và cơ chế cảnh báo chưa đạt yêu cầu triển khai |
| `feature/phase-5b-ai-integration-qa` · nền `90cae90` | Ghi lô idempotent, CSV, phục hồi phiên, kiểm soát cache, các sửa P0 dưới đây | Webcam thật, câu thoại, thẩm định ngưỡng, quy trình thông báo bác sĩ và nghiệm thu thực địa còn mở |

## Sửa P0 trong phạm vi tích hợp

- **Báo đau phải dừng ngay.** Chọn “Có” ở câu hỏi đau đi qua cùng đường dừng với nút báo đau. Client dừng lấy mẫu và gửi sự kiện ngay trong khi xử lý các mẫu đang chờ. Các loại cảnh báo chưa xác nhận được giữ để gửi lại khi phục hồi. Trường hợp báo đau ở yêu cầu hoàn tất trực tiếp cũng sinh sự kiện với góc và timestamp rỗng nếu thiếu bằng chứng.
- **Bác sĩ cần thấy cảnh báo trước khi phiên đóng.** API lập lý do chuyển duyệt khi nhận sự kiện. Hàng chờ tự làm mới khi đang mở và cho thấy phiên còn đang thực hiện. Chi tiết phiên hiện cảnh báo dù API hoàn tất gặp lỗi. Nếu báo đau đi kèm góc thực sự vượt giới hạn đã đặt, server lưu cả hai lý do, kể cả khi mẫu tương ứng chưa ghi được. Góc từ sự kiện không tham gia ROM. Server tiếp tục ghi sự kiện tối đa một lần mỗi loại mỗi phiên.
- **Phân biệt bản nháp khi tải dữ liệu.** CSV đánh dấu `draft_pending_review` hoặc `reviewed` theo nhật ký duyệt. Mỗi dòng vẫn biểu diễn mẫu đo nguồn. Sửa kết luận tạo bản ghi duyệt riêng và giữ nguyên góc từng mẫu.

## Schema và API

| Luồng | Ánh xạ trong repo | Khoảng cách |
|---|---|---|
| Phiếu đo và hồ sơ | `patients`, `exercises`, `rehabilitation_sessions`. ID nội bộ, mã bệnh nhân demo qua liên kết, bên, khớp/động tác qua danh mục, kiểu đo, thời điểm UTC, góc đánh giá, nguồn và trạng thái | Chưa có `age_group` và `gender`. UI tính thời lượng phiên và khoảng thời gian lấy mẫu từ thời điểm/offset. Khoa cần chốt trường nào phải đi cùng phiếu xuất và chi tiết nhóm tuổi |
| Mẫu, chất lượng và hoàn tất | `measurements` cùng POST đơn/lô. Góc không hợp lệ là `null`; lý do, bù trừ, confidence và provenance được lưu. PATCH hoàn tất tính kết quả từ mẫu hợp lệ, loại bù trừ khỏi ROM | Sai lệch/cường độ mất tracking giữa các khung đã được lấy thưa chỉ kiểm tra trên dữ liệu ghi nhận. Định nghĩa confidence tổng hợp và phiên đo có chất lượng hỗn hợp cần xác nhận |
| Dừng khẩn và cảnh báo | `SafetyEvent`, `POST /sessions/{id}/safety-events` và hàng chờ `/reviews`. Review chính thức chỉ mở khi phiên đã hoàn tất | Đường cảnh báo hiện cần kết nối và người nhận vào ứng dụng. Cần khoa chốt người chịu trách nhiệm, kênh ngoài ứng dụng và cách làm việc khi mất mạng |
| Duyệt và audit | `DoctorReview` liên kết phiên, quyết định, lý do sửa, bản gốc, giá trị sau duyệt, thời điểm và trigger append-only. API trả riêng mức gợi ý, `needs_review` và lịch sử | Mật khẩu dùng chung chưa gắn người kê/duyệt. Tài liệu 03 đặt tên “13 thực thể” nhưng phần được cung cấp chỉ mô tả chi tiết `MeasurementSession` và `DoctorReview`. Các thực thể còn lại cần đặc tả trước khi cam kết schema đầy đủ |
| Bài tập tại nhà | Nhánh Home có `exercise_plans`, `plan_id`, API đơn, link theo token và tiến độ | API phiên theo token chưa thu hẹp DTO, còn trả ID hồ sơ nội bộ và dữ liệu đánh giá. Trang đơn có kiểm tra hạn, còn handler phiên chủ yếu kiểm tra quyền sở hữu. Cần chốt quyền đọc/ghi sau khi hết hạn hoặc dừng đơn, che token trong log, và tránh một cửa sổ đóng nhầm buổi của cửa sổ khác |

## Truy vết sáu ca giả lập

| Ca | Phép kiểm đã có hoặc bổ sung | Giới hạn bằng chứng |
|---|---|---|
| 01 · Vai gấp bình thường | BE giữ kết quả gợi ý bình thường, không vào hàng chờ theo rủi ro, chưa có bản duyệt | Góc là đầu vào giả lập |
| 02 · Vai sát biên | BE xác nhận bên trái, 160,2°, mức nghi ngờ và vùng đệm, đau thiếu giữ `null` | Quy ước ranh giới số thập phân cần khoa xác nhận |
| 03 · Nghiêng thân | FE hình học vai với nghiêng thân. BE loại mẫu 152° khi có bù trừ, giữ mẫu sạch 135,5° nếu đo riêng, hoặc để góc rỗng khi chỉ có mẫu bù trừ. Ca vào hàng chờ | Không suy ra góc sạch từ góc đã bù trừ |
| 04 · Khuất và lệch góc | BE từ chối cặp độ tin cậy/mặt phẳng khi người gửi cố ghi góc là hợp lệ, giữ mẫu lỗi với góc rỗng và kiểm tra gối chưa có trong danh mục. FE có test lý do mất tracking | Ca kiểm tra chất lượng được chuyển sang động tác vai được hỗ trợ. Đo camera gối còn ngoài MVP |
| 05 · Thiếu duỗi khuỷu | BE giữ 14° là hạn chế và chuyển duyệt khi nằm trong đệm quanh 10°. Góc 0° có ca riêng | Quá duỗi cần góc có dấu và xác nhận phương pháp |
| 06 · Đau và vượt giới hạn | BE kiểm tra cả hai sự kiện, trường hợp mẫu chưa lưu, retry và đau khi hoàn tất. E2E mô phỏng báo đau, vượt giới hạn và API hoàn tất lỗi, xác nhận hàng chờ thấy phiên đang mở | Lệnh thoại và luồng tại nhà thực tế còn mở. Test backend nhánh Home chạy riêng, luồng này chưa được đưa vào Phase 5B |

## Hạng mục cần xác nhận và quyết định triển khai

- **Huy và khoa** xác nhận ngưỡng confidence, độ lệch khỏi mặt phẳng, mức nhún vai và ưỡn lưng, độ tin cậy tổng hợp, điều kiện tính/đánh dấu lần lặp có bù trừ, biên thập phân và quá duỗi. Giữ ngưỡng triển khai hiện tại trong bản rà soát. Tài liệu 03 nêu rõ 12° cho nghiêng thân và ±5° cho đệm. Các con số đề xuất khác trong code vẫn cần đối chiếu.
- **Dương và khoa** duyệt câu hướng dẫn, nghiệm thu webcam, xác định người nhận cảnh báo và quy trình mất kết nối, quyết định trường dữ liệu tối thiểu. Duy trì ranh giới hồ sơ giả lập, không dùng PII trong trường tên/mã tự do. Yêu cầu pháp lý, điều kiện đồng thuận và quản lý thiết bị cần đơn vị có thẩm quyền xác nhận trước pilot thật.
- **Bài tập tại nhà** tiếp tục ở nhánh riêng. Quy định lại hạn token trên toàn bộ API phiên, thu hẹp dữ liệu công khai, bảo vệ token trong log, thêm kiểm thử đồng thời và diễn tập di trú/rollback. Thẩm định câu hướng dẫn và giới hạn do người có quyền kê. Qua kiểm thử của nhánh Home chưa đủ để bật tính năng trong Phase 5B.
- **Đo giá trị thực địa** dùng các ca giả lập tương đương để đo riêng nhập liệu, xử lý, rà soát/sửa và duyệt. Ghi điều kiện, số người và cách xử lý ca lỗi. Thống kê benchmark AI nằm ngoài phép đo đầu–cuối này.

[Ma trận](survey-requirements-matrix.md) ghi trạng thái theo từng nhánh. [Checklist](survey-acceptance-checklist.md) ghi việc phải xác nhận trước khi nâng phạm vi.

## Cập nhật tích hợp Phase 6

Nhận xét về token, dữ liệu trả về và cạnh tranh ở bảng trên mô tả nhánh Home gốc. Bản tích hợp kiểm tra token, hạn, trạng thái và quyền sở hữu trong giao dịch SQLite. Link thu hồi khi đổi. Khi dừng đơn, chỉ phiên đang mở có cửa sổ ngắn để khôi phục, ghi cảnh báo và hoàn tất. Bắt đầu từ hai tab tạo tối đa một phiên. DTO phiên và mẫu công khai bỏ định danh hồ sơ, định danh đơn và nhật ký duyệt. Các kết luận về quyền theo vai trò, quy trình khoa và giới hạn đánh giá AI vẫn chờ xác nhận. [Báo cáo Phase 6](phase-6-qa.md)
