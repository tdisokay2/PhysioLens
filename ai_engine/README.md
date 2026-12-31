# AI Engine

Trịnh Gia Huy phụ trách triển khai pose và landmark, góc khuỷu tay, ROM, số lần lặp, độ tin cậy, làm mượt và xử lý khung hình lỗi. Huy viết unit test, đánh giá thuật toán và hiệu năng, rồi hỗ trợ xác nhận bản tích hợp với webcam. MediaPipe và OpenCV là các công cụ dự kiến. Repository hiện có dự thảo giao diện adapter và phần xem trước camera.

Huy bàn giao runtime, quy ước đầu ra và mẫu kiểm thử có nhãn theo [hợp đồng đo lường](../docs/ai-measurement-contract.md). Nguyễn Triều Dương dùng đầu ra này để tích hợp luồng camera, API và QA hệ thống. Đánh giá trên chuỗi giả lập và thử nghiệm webcam được ghi riêng.
