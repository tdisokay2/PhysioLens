# Checklist nghiệm thu khảo sát E08

Ghi ngày, commit, môi trường, trình duyệt, chế độ, ID phiên giả lập, kết quả và người thực hiện. Dương chịu trách nhiệm luồng hệ thống. Huy chịu trách nhiệm phép đo và chất lượng AI. Chỉ sử dụng hồ sơ giả lập, ca kiểm thử dẫn xuất, dữ liệu công khai hợp lệ hoặc người tình nguyện được phép tham gia buổi kiểm tra webcam.

## Đối chiếu kỹ thuật Phase 5B

- [x] Đọc đủ năm tài liệu. Đối chiếu `main`, nhánh Camera, nhánh Home và bản QA. Truy vết các mục E08-01 đến E08-28. [Ma trận yêu cầu](survey-requirements-matrix.md)
- [x] Dùng BE và FE kiểm tra ca 01–05. Kiểm tra góc 0°, góc lỗi rỗng, ngưỡng đệm, loại mẫu bù trừ, phân loại thiếu duỗi và phạm vi danh mục.
- [x] Kiểm tra ca 06 tại API. Cảnh báo đã lưu vẫn xuất hiện khi phiên còn mở. Kiểm tra cả hai lý do nếu có đau và góc vượt giới hạn, gửi lại sự kiện không tạo bản sao, thiếu giá trị không được điền thay.
- [x] Kiểm tra hoàn tất theo mẫu đã lưu, thống nhất nguồn mẫu/phiên, và giữ bản gốc cùng lý do/thời điểm khi bác sĩ sửa. Kiểm tra trạng thái duyệt ở CSV.
- [x] Playwright bản cập nhật có 22 ca qua, không có ca lỗi và 1 ca video thật bỏ qua vì thiếu `PHYSIOLENS_POSE_VIDEO`. Test báo đau từ form vẫn thấy cảnh báo trong hàng chờ khi API hoàn tất thất bại.
- [x] Lượt nghiệm thu cuối kiểm tra thêm sáu trường hợp ghi lô camera và cảnh báo đồng thời với hoàn tất phiên. Cả sáu qua. [Kết quả nghiệm thu cuối](phase-5b-qa.md#nghiệm-thu-cuối-và-chuẩn-bị-merge)

## Nghiệm thu webcam và an toàn · Dương + Huy

- [x] Dương đã chạy luồng webcam thật và xác nhận hoạt động ổn định. Phiên camera đã lưu vẫn mở lại được sau khi tải lại trang, và CSV từ phiên đó tải xuống, mở được. Chưa ghi nhận cấu hình thiết bị, ID phiên hoặc kết quả riêng cho từng tình huống an toàn.

- [ ] Dương kiểm tra cấp/từ chối quyền camera, chỉ báo đang bật, dừng track khi tắt/rời trang và Network trong trình duyệt chỉ có dữ liệu đo gửi lên API. Tệp ảnh hoặc video nhận dạng không xuất hiện ở upload, log hoặc dữ liệu lưu.
- [ ] Huy đo cả hai bên khuỷu khi duỗi gần 0°, gấp và trở về tư thế đầu. Tách kiểm tra vai gấp/dạng. Ghi sai lệch so với phép đo đối chiếu, FPS, độ trễ, tỷ lệ khung hợp lệ và điều kiện quay.
- [ ] Che mốc hoặc đổi ra ngoài mặt phẳng đo. Xác nhận góc rỗng khi bị từ chối, có hướng dẫn chỉnh và chu kỳ dở không tự cộng. Đối chiếu mẫu sạch và mẫu nghiêng thân/nhún vai/ưỡn lưng qua các điều kiện được khoa duyệt.
- [ ] Kiểm tra báo đau, bấm dừng và mô phỏng vượt giới hạn đã đặt. Xác nhận ngừng lấy mẫu ngay, giữ cảnh báo, mở hàng chờ trong trình duyệt thứ hai và kiểm tra khi hoàn tất bị gián đoạn. Trình bày rõ nút dừng và tình trạng lệnh thoại trong demo.
- [ ] Hoàn tất phiên, mở lại lịch sử và CSV. Đối chiếu ROM/đếm lần lặp với mẫu hợp lệ, trạng thái bản nháp, nguồn camera và giá trị đau chưa ghi nhận. Chạy lại một phiên mock và so sánh cờ nguồn.
- [ ] Dương xác nhận quy trình khi mạng mất hoàn toàn hoặc người nhận chưa mở hàng chờ, gồm người nhận, kênh, thời hạn và cách xử lý ngoài giờ. Thử lại với luồng cảnh báo đã được duyệt.

## Duyệt của khoa và nghiệm thu thực địa

- [ ] Huy xin xác nhận bằng văn bản phương pháp và ngưỡng còn mở. Tách hiệu năng hình học trên dữ liệu giả lập, độ chính xác trên dữ liệu đối chiếu và hành vi webcam tại buổi demo.
- [ ] Dương xin duyệt các câu nhắc tư thế, mất tracking, vượt ngưỡng, báo đau và dừng. Xác nhận yêu cầu thoại cục bộ và chỉ báo nếu mở micro.
- [ ] Dương đối chiếu phiếu phiên với công việc bác sĩ/KTV. Chốt nhóm tuổi, giới, đơn vị thời lượng, trường phiếu, định danh người duyệt và các thực thể còn thiếu trong tài liệu tham chiếu.
- [ ] Dương đo tổng thời gian đầu–cuối bao gồm nhập, xử lý, đọc soát, sửa và bấm duyệt. Ghi từng chặng, tổng, điều kiện thử và trường hợp phải đo lại.
- [ ] Trước mọi pilot có dữ liệu thật, xác nhận quyền xử lý và đồng thuận, phân quyền theo người, hạn lưu, biện pháp giảm tái định danh và hồ sơ áp dụng quy định với đơn vị có thẩm quyền.

## Cửa kiểm riêng nếu mở tính năng tại nhà · Dương

- [ ] Bác sĩ được phân quyền mới tạo/dừng đơn, thay link và duyệt. Người tập thấy đúng bài, bên, số lần, giới hạn và tiến độ của đơn được cấp.
- [ ] Dùng hai đơn và hai tab để kiểm tra quyền sở hữu, hết hạn, đổi link, dừng đơn đang tập, phiên bỏ dở và tạo đồng thời. Chốt thời gian gửi cảnh báo hoặc hoàn tất an toàn sau thu hồi.
- [ ] Xác minh dữ liệu trả qua link công khai tối thiểu, phản hồi riêng tư, log không chứa token có thể tái sử dụng và request không lộ danh tính nội bộ.
- [ ] Kiểm tra giữ đơn sau đau/vượt giới hạn, bác sĩ duyệt trước khi mở lại, nâng cấp từ SQLite v0/v1 và khôi phục từ bản sao lưu thử nghiệm.

Checklist này đánh giá prototype kỹ thuật. Hạng mục còn mở được giữ trong [phân tích khoảng cách](survey-gap-analysis.md).

## Bổ sung nghiệm thu Phase 6

- [x] Kiểm thử API với tạo đồng thời, gửi lô trùng, hết hạn và thu hồi trên tất cả đường dẫn phiên, scope theo đơn và phiên đã hoàn tất.
- [x] Rà DTO công khai, cache, referrer và chặn log token tại ứng dụng. Log của hosting và tunnel thuộc phần xác minh triển khai.
- [ ] Dương chạy checklist webcam tại nhà trên bản tích hợp Phase 6 và ghi lại các ca trên hai tab, khi link hết hạn và khi dừng đơn đang tập. [Checklist Phase 6](phase-6-qa.md)
