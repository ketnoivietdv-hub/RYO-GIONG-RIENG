# Kết nối Văn phòng Ryo Giồng Riềng

Bản chạy thử dùng được khi chưa có khóa. Để dùng dịch vụ thật, người quản trị cần quyền của chi nhánh trên Fanpage và tài khoản API riêng. Chỉ bật phần cần dùng. Không nhập mật khẩu Facebook, Zalo hoặc khóa OpenAI vào cuộc trò chuyện.

## 1. Chạy trong mạng riêng

1. Cài [Node.js](https://nodejs.org/) bản 22.16 trở lên. Khuyến nghị bản 24 LTS.
2. Giải nén, mở cửa sổ lệnh trong thư mục chứa `server.mjs`. Sao chép `.env.example` thành `.env`, giữ `HOST=127.0.0.1` khi chạy trên máy cá nhân. Nếu không có tệp `.env`, máy chủ mặc định lắng nghe trên mọi giao diện mạng để hỗ trợ bản xem thử.
3. Chạy `node server.mjs` rồi mở [http://127.0.0.1:3000](http://127.0.0.1:3000) trên máy đó. Không cần cài thêm gói.
4. Để bật kết nối thật, tạo một khóa quản trị riêng bằng lệnh dưới đây. Ghi chuỗi vừa tạo vào `ADMIN_KEY` trong `.env` và cất trong trình quản lý mật khẩu.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Sau mỗi lần sửa `.env`, dừng máy chủ bằng Ctrl+C và chạy lại. Nhập **khóa quản trị** trong phần cài đặt của ứng dụng. Khóa này phải dài từ 32 đến 240 ký tự ASCII không có dấu cách. Ai có khóa đều có thể xem tin nhắn, dùng ngân sách AI hoặc đăng bài nếu các dịch vụ đó đã được bật. Không lưu `.env` vào thư mục `public`, kho mã nguồn, bản sao gửi người khác hoặc bản tải về. Chỉ cho tài khoản chạy ứng dụng quyền đọc tệp.

## 2. Soạn bài, tư vấn và tạo ảnh bằng OpenAI

- Dùng [OpenAI Platform](https://platform.openai.com/api-keys) để tạo khóa dự án và kiểm tra thanh toán, quyền mô hình và hạn mức. Chi phí API tính riêng với gói ChatGPT. Xem [bảng giá](https://openai.com/api/pricing/).
- Đặt `OPENAI_API_KEY` trong `.env`. Mặc định dùng [gpt-5.4-mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) qua Responses API và [gpt-image-2.5-sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst) qua Images API, ảnh JPEG vuông 1024 px. Có thể đổi `OPENAI_TEXT_MODEL` và `OPENAI_IMAGE_MODEL` theo [tài liệu tạo ảnh](https://developers.openai.com/api/docs/guides/image-generation) và quyền dự án.
- Lệnh sau liệt kê các mã mô hình GPT dự án nhìn thấy. Lệnh chỉ đọc danh sách, không tạo nội dung. Hãy đối chiếu với quyền dùng API thực tế, rồi thử một yêu cầu nhỏ trong ứng dụng khi chấp nhận chi phí.

```sh
node --env-file=.env -e "fetch('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY}}).then(async r=>console.log(r.ok?(await r.json()).data.map(m=>m.id).filter(id=>id.startsWith('gpt-')).sort():r.status))"
```

Khi dùng AI thật, nội dung nhập và thông tin công khai đã khai báo về chi nhánh sẽ được gửi đến OpenAI. Máy chủ lọc một số chuỗi số, email và liên kết trong yêu cầu. Hãy xóa tên, địa chỉ riêng, mã đơn và thông tin nhạy cảm trước khi dùng AI. Không đưa dữ liệu riêng vào hồ sơ công khai. Tùy chọn `store: false` cho Responses API không loại trừ mọi hình thức lưu dữ liệu của nhà cung cấp. Xem [tài liệu về dữ liệu](https://developers.openai.com/api/docs/guides/your-data).

## 3. Đăng bài lên Fanpage

1. Xác nhận quyền của chi nhánh với chủ thương hiệu. Dùng ứng dụng [Meta for Developers](https://developers.facebook.com/apps/) có quyền quản trị Trang phù hợp. Yêu cầu quyền qua luồng Facebook Login của Meta. Các quyền thường cần cho nội dung gồm `pages_manage_posts`, `pages_read_engagement` và `pages_show_list`. Đối chiếu [Posts](https://developers.facebook.com/docs/pages-api/posts/) và [Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/) theo tác vụ. Hoàn tất đánh giá ứng dụng nếu Meta yêu cầu.
2. Điền `FB_PAGE_ID` là ID số của đúng Fanpage và `FB_PAGE_TOKEN` là Page Access Token tương ứng. Theo dõi thời hạn và thu hồi mã khi không còn dùng. `FB_GRAPH_VERSION` mặc định là `v26.0`, kiểm tra [phiên bản Graph API](https://developers.facebook.com/docs/graph-api/changelog/versions/) trước khi triển khai.
3. Kiểm tra lại Trang, giá, địa bàn, quyền sử dụng ảnh và nội dung trước khi duyệt. Máy chủ chỉ gửi khi yêu cầu có `confirmed: true`. Giới hạn của bản này là 10.000 ký tự và một ảnh JPEG hoặc PNG tối đa 4 MB. Ưu tiên JPEG cho ảnh lớn.
4. Máy chủ hỗ trợ yêu cầu đặt lịch cho Facebook với trường `scheduledAt` dạng ISO có múi giờ, từ 10 phút đến 30 ngày tới. Chỉ coi lịch đã gửi cho Facebook khi có xác nhận từ Meta. Đối chiếu và thay đổi lịch đã gửi trong Meta Business Suite. Nếu mất kết nối, kiểm tra Trang trước khi bấm lại.

## 4. Nhận và trả lời khách trên Messenger

- Dùng máy chủ HTTPS hoạt động liên tục, tên miền riêng và đường dẫn `/api/webhook/facebook`. Bản xem thử cần đăng nhập và địa chỉ máy cá nhân không phải địa chỉ Meta có thể gọi. Nên công khai duy nhất đường dẫn webhook qua reverse proxy, bảo vệ giao diện còn lại bằng xác thực riêng và HTTPS. Tránh ghi nội dung tin, tiêu đề xác thực hoặc chuỗi truy vấn webhook vào nhật ký.
- Điền `FB_APP_SECRET` của ứng dụng Meta. Tạo một chuỗi ngẫu nhiên mới cho `FB_VERIFY_TOKEN`, khác khóa quản trị và các khóa còn lại. Nhập cùng chuỗi này vào ô Verify Token ở Meta.
- Bật Messenger và Webhooks cho đối tượng Page, đăng ký trường `messages`, liên kết đúng Trang. Kiểm tra quyền `pages_messaging`, `pages_manage_metadata` và các yêu cầu xét duyệt phù hợp. Xem [Webhooks](https://developers.facebook.com/docs/messenger-platform/webhooks/) và [Send API](https://developers.facebook.com/docs/messenger-platform/send-messages/).
- Kiểm tra với tài khoản thử nghiệm được phép nhắn đến Trang. Tin văn bản mới xuất hiện sau khi Meta gửi sự kiện có chữ ký hợp lệ. Máy chủ lưu tạm tối đa 500 tin gần đây trong 24 giờ. Khởi động lại sẽ mất bản lưu tạm. Messenger vẫn là nơi tra cứu lịch sử. Bản này không tải lịch sử, ảnh, bình luận hoặc tên thật của khách.
- Chỉ duyệt gửi trả lời trong 24 giờ kể từ tin đến được chọn. Ứng dụng không tự trả lời, không tự tra giá theo quãng đường hoặc kiểm tra trạng thái đơn trong hệ thống điều phối Ryo.

## 5. Zalo cá nhân và kiểm tra vận hành

Với Zalo cá nhân, hãy sao chép nội dung, tải ảnh xuống rồi đăng hoặc gửi trong Zalo. Ứng dụng không đọc hộp thư Zalo và không cần mã đăng nhập. Zalo Official Account cần quy trình kết nối riêng.

Kiểm tra trạng thái cấu hình tại `/api/status`. Máy chủ báo đã có cấu hình khi có biến môi trường phù hợp. Quyền thực tế, hạn mức và kết nối mạng vẫn cần thử trên tài khoản được phép. Chạy `node --test server.test.mjs` để kiểm tra luồng máy chủ bằng dữ liệu giả, không phát sinh bài đăng hay chi phí API. Nếu vận hành nhiều nhân viên, cần bổ sung tài khoản riêng, phân quyền, lịch sử duyệt và chính sách lưu dữ liệu trước khi mở rộng.
