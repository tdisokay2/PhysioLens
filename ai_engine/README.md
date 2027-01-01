# AI Engine

<<<<<<< HEAD
Trịnh Gia Huy phụ trách triển khai pose và landmark, góc khuỷu tay, ROM, số lần lặp, độ tin cậy, làm mượt và xử lý khung hình lỗi. Huy viết unit test, đánh giá thuật toán và hiệu năng, rồi hỗ trợ xác nhận bản tích hợp với webcam. MediaPipe và OpenCV là các công cụ dự kiến. Repository hiện có dự thảo giao diện adapter và phần xem trước camera.

Huy bàn giao runtime, quy ước đầu ra và mẫu kiểm thử có nhãn theo [hợp đồng đo lường](../docs/ai-measurement-contract.md). Nguyễn Triều Dương dùng đầu ra này để tích hợp luồng camera, API và QA hệ thống. Đánh giá trên chuỗi giả lập và thử nghiệm webcam được ghi riêng.
=======
Huy phụ trách AI Engine. Engine đang dùng là MediaPipe Pose Landmarker Full, chạy trong trình duyệt để video không rời thiết bị. Vì vậy code nằm trong `frontend/lib/`: `pose-worker.ts` và `mediapipe-adapter.ts` nhận diện tư thế, `posture.ts` chọn điểm mốc và phát hiện bù trừ, `joint-tracker.ts` tính góc và đếm lần lặp, `camera-recording.ts` lấy mẫu để lưu.

Quy ước đo nằm trong [hợp đồng đo lường](../docs/ai-measurement-contract.md). Phần đánh giá MediaPipe, RTMPose và ViTPose nằm trong [evaluation](../evaluation/README.md).
>>>>>>> 63ab114 (feat: measure joints by camera and apply the clinical ROM rules)
