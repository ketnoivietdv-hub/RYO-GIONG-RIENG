# Ryo Giồng Riềng

## Chạy thử và kiểm tra

Dùng Node.js 24 LTS. Hai ứng dụng và các kiểm thử chính không cần tải thêm gói npm. Thực hiện ở thư mục chứa tài liệu này.

```sh
node build.mjs
node local.mjs
```

Bản thử dành cho một máy tính. Mở http://127.0.0.1:4310/#fleet và http://127.0.0.1:4311/ trên cùng máy. Cổng 4310 và 4311 chỉ lắng nghe trên địa chỉ nội bộ. Máy chủ tạo khóa liên kết tạm trong bộ nhớ. Dữ liệu ví dụ nằm trong thư mục .ryo-demo và bộ nhớ trình duyệt. Mọi người có quyền dùng máy đều có thể truy cập bản thử. Không dùng với thông tin thật, không chuyển tiếp cổng hoặc mở máy chủ thử ra Internet.

Chạy `node check.mjs` để dựng lại từ nguồn rồi chạy các kiểm thử máy chủ, dữ liệu, hoa hồng, xuất bảng và bản thử. Mã trong `ui-tests/` kiểm tra giao diện bằng jsdom và IndexedDB giả lập. Muốn chạy thêm nhóm này, dùng Node 24, chuyển vào `ui-tests`, chạy `npm install --ignore-scripts` rồi `npm test`. Chỉ nhóm kiểm thử tùy chọn này cần npm và Internet để cài thư viện. Trên Linux có thể chạy `sha256sum -c SHA256SUMS.txt` tại thư mục gốc để so với bộ gốc.

## Bản 9 · Vận hành theo ca

1. Chủ mở **Điều hành shipper → Lịch ca** (`/#shifts`) để **Tạo ca** theo ngày và khung giờ, đặt **tên ca** (Ca sáng, Ca tối), có thể để trống shipper rồi **Gắn shipper** sau. Form gợi ý shipper hay làm cùng tên ca / khung giờ. Tên ca hiện trên lịch. Shipper vẫn mở **Ca trực → Đăng ký ca trực** nếu tự đăng ký. Chủ duyệt, từ chối hoặc hủy ca. Dùng giờ Việt Nam, mỗi ca từ 30 phút tới 16 giờ. Giờ ra sớm hơn giờ vào được tính sang hôm sau. Giờ đăng ký khác giờ chấm công. Shipper vẫn phải bấm vào ca, kết thúc ca ở **Giao đơn**. Chủ có thể lọc theo người, ngày, ca trống, trễ hoặc vắng và xuất CSV.
2. Mở **Điều phối** (`/#fleet`) hoặc **Tổng quan** (`/#glance`). Tổng quan hôm nay tách đơn app Ryo, đơn văn phòng giao ngoài, **đơn shipper tự đi** (số đơn + **phí tự đi** còn thu / đã thu, tách phí VP giao). **Đơn ngoài** (`/#outside`) lọc Tự đi / Văn phòng phát, hiện số đơn và phí từng nguồn. **Đối soát** ghi **Phí tự đi** (N đơn tự đi) và **Phí VP giao** (mã đơn). Bảng nhắc kiểm tra chuyến ngoài từ 45 phút, ca chờ duyệt và khoản báo nộp. Không tự phạt, tự kết thúc chuyến hay theo dõi vị trí. Trạng thái dựa trên thao tác trong hệ thống. Điều phối, Lịch ca và Đối soát tự cập nhật vài giây khi đang mở. Bảng điều phối vẫn nhận trạng thái và đơn mới khi đang tìm shipper. Shipper đã khóa hiện **Đã ngừng truy cập / Đã khóa**. **Mở khóa** cấp mã mới nếu họ quay lại. **Xóa hẳn** (sau xác nhận) gỡ khỏi danh sách điều phối; không hoàn tác. Phải khóa trước, và không còn COD hay phí ngoài chưa đối soát. Quản lý nhóm chỉ khóa hoặc xóa khỏi nhóm, không xóa hẳn.
3. Shipper xem **Thu nhập** trong 1, 7 hoặc 30 ngày. Sau khi giao tiền, vào **Bàn giao → Cần nộp**, chọn khoản và **Báo đã nộp**. Khoản cũ chưa thu vẫn cần xử lý. Chủ mở **Đối soát** (`/#receipts`): mặc định **Cần thu**, từng shipper hiện **COD**, **phí tự đi** và **phí VP giao**, **Chốt** một lần. **Thiếu số liệu** tách chip riêng, không gộp vào số phải nộp. Với phí do quản lý thu, ghi riêng khoản quản lý còn phải nộp trong **Hoa hồng**. Việc báo nộp chưa xóa công nợ. Ứng dụng chỉ ghi sổ, không chuyển tiền.
4. **Thu chi** (`/#cashbook`) dùng phiếu do chủ nhập trên máy và có phần phân tích đơn tính riêng từ sổ điều phối. Xem ngày, xu hướng bảy ngày, các khoản thiếu dữ liệu, sao chép hoặc in tổng kết, xuất bảng CSV. Không nhập COD thu hộ vào doanh thu. Không ghi hai lần một khoản. Dự tính từ đơn chưa phải lợi nhuận kế toán.
5. **Nhật ký** (`/#history`) lưu tối đa 500 thay đổi điều phối gần nhất từ bản 9. Lọc theo ngày, vai trò và từ khóa. Chọn **Bản đối chiếu** để tải JSON hoặc tạo bản lưu tay. Khi phát sinh giao dịch, máy chủ tạo bản theo ngày rồi cập nhật nếu đã cách lần lưu gần nhất ít nhất 15 phút. Có 7 vị trí luân phiên theo ngày trong tuần và một vị trí lưu tay. Bản này có tên nhân sự, số tiền, không chứa mã đăng nhập hay ghi chú giao hàng. Giữ tệp riêng. Muốn phục hồi kho dữ liệu sản xuất cần bản sao R2 do kỹ thuật quản lý.
6. **Khách hàng** (`/#customers`) lưu danh bạ và lịch hẹn trên trình duyệt. Chỉ ghi thông tin được khách đồng ý. Lời nhắc xuất hiện trong **Việc hôm nay**. Không gửi tin tự động.
7. Ở **Cài đặt** (`/#settings`), mục **Dự phòng trên máy** giữ tối đa 7 ngày có sử dụng, 2 bản tay và 2 bản trước phục hồi, trong giới hạn dung lượng. Bản dự phòng và bản đồng bộ tài khoản có sổ thu chi, không có danh bạ, hội thoại hoặc sổ điều phối. Trước khi đổi máy, dùng **Dữ liệu trên máy này → Tải bản sao** để lưu cả danh bạ và hội thoại nhập tay, rồi cất ở nơi riêng tư. Xóa dữ liệu trình duyệt có thể làm mất bản lưu trên máy. Hãy chọn một máy làm nơi nhập sổ chính, kiểm tra thời điểm lưu trước khi đồng bộ hoặc phục hồi để tránh ghi đè.

## Làm việc trước khi cấp quyền cho các nền tảng

1. Vào **Chuẩn bị kênh** tại `/#channels`. Đặt tên gợi nhớ cho từng Fanpage, tài khoản Zalo. Kiểm tra khu vực, điện thoại, giờ mở cửa và bảng phí trong Cài đặt. Tên kênh chỉ dùng để phân loại. Không nhập mật khẩu, mã xác minh hoặc khóa dịch vụ.
2. Mở **Việc hôm nay** tại `/#today` và chọn **Lập lịch 7 ngày**. Chọn 1 đến 7 ngày, tên kênh và chủ đề. Kiểm tra từng nội dung trước khi lưu. Bản mới ở trạng thái chờ duyệt. Hệ thống bỏ qua lịch trùng, thời điểm đã qua và ngày có chỉnh sửa chưa lưu trong Nội dung mỗi ngày. Story dùng tên Fanpage. Nếu không chọn tên, lịch chưa gán sẽ giữ giờ cho cả kênh đó.
3. Mở **Nội dung mỗi ngày** để duyệt theo ngày hoặc duyệt từng bài. Duyệt chỉ tạo lịch nhắc trong văn phòng. Khi đến giờ, tự chép bài, tải ảnh và đăng trên đúng kênh. Với thông báo Ryo, kiểm tra nội dung và đối tượng nhận trên cổng nhượng quyền rồi tự gửi. Chỉ đánh dấu hoàn tất sau khi gửi thành công.
4. **Việc hôm nay** ưu tiên bài đến hạn và các câu hỏi còn chờ. Danh sách chờ duyệt gồm cả ngày tới. Dùng biểu tượng đồng hồ để đổi giờ mà vẫn giữ trạng thái. Phần tổng kết đếm bài theo ngày trong lịch và câu hỏi theo ngày tiếp nhận. Bản chép tổng kết không kèm tin nhắn khách.
5. Trong **Hộp thư**, chọn **Nhập tin** và bỏ thông tin riêng trước khi lưu. **Trả lời nhanh** có 8 mẫu và cho phép lưu thêm 40 mẫu riêng. Chèn vào ô soạn, kiểm tra rồi sao chép để tự gửi. Đánh dấu đã xử lý chỉ cập nhật trên máy.
6. Dữ liệu nằm trong trình duyệt. Tệp dự phòng từ **Cài đặt** có cả hội thoại, cần giữ kín. Nếu chủ động đồng bộ giữa hai máy, mẫu trả lời đi cùng lịch và bài viết, hội thoại nhập tay ở lại trên máy cũ. Tải bản sao của máy đích trước khi thay dữ liệu.

## Sơ đồ tệp

| Đường dẫn | Vai trò |
|---|---|
| van-phong/dist | HTML, CSS, JavaScript gốc, phông chữ, hình ảnh và ghi chú bản quyền. Chỉnh trực tiếp tại đây. |
| van-phong/worker | Đồng bộ tài khoản, xác thực lệnh điều phối và tải mã nguồn từ Văn phòng riêng. |
| van-phong/source | Mã và hướng dẫn cho máy chủ nội dung tùy chọn có kết nối OpenAI API, Meta và Messenger. |
| shipper/driver | Trang điện thoại để đăng nhập bằng mã, báo ca và cập nhật đơn. |
| shipper/worker/engine.mjs | Nhật ký ca, vận đơn, phí ngoài, thu hộ, phân công quản lý, hoa hồng và đối soát. |
| shipper/worker/main.mjs | Phân tách quyền của trang shipper và lệnh từ Văn phòng. |
| van-phong/dist/commission.js | Thiết lập mức chia, lọc kỳ, phân nhóm và chốt thanh toán. |
| van-phong/dist/commission-export.js | Xuất CSV và lập bảng kê cá nhân. |
| local.mjs | Máy chủ mô phỏng R2 và hai trang chỉ trên máy này. |
| build.mjs | Dựng cả hai ứng dụng, mỗi ứng dụng có tập tin dist/server/index.js được sinh tự động. |

Tệp sinh tự động không đóng kèm để tránh trùng lặp. Chỉnh tệp nguồn rồi dựng lại. Giữ cả hai thư mục cạnh nhau. Khi chạy riêng tệp scripts/build.mjs, cần đứng ở đúng thư mục dự án. Các tệp .openai/hosting.json là dấu vết ChatGPT Sites cũ, không dùng khi chạy `node host.mjs`.

## Tạo đơn

1. Vào **Điều hành shipper → Tạo đơn** hoặc mở đường dẫn Văn phòng có đuôi `/#offers`. Cần ít nhất một shipper đang trong ca, báo **Rảnh**. Chủ có thể chọn tất cả hoặc giới hạn trong một nhóm điều phối. Có thể chọn một shipper rảnh để **giao thẳng**; đơn hiện ngay trên trang chấm công của người đó. Nếu để **Ai nhận trước**, người vừa trở lại trạng thái Rảnh cũng có thể nhận nếu đơn còn mở.
2. Khi giao thẳng, không cần thời gian chờ hay ưu tiên ít đơn. Khi để ai nhận trước, chọn khoảng chờ 5, 10, 15 hoặc 30 phút. Có thể **Dán tin Fanpage / Zalo** để điền SĐT, khu vực lấy/giao và hàng cần mua, rồi kiểm tra trước khi tạo. Ứng dụng chưa tự kéo tin từ Fanpage hay Zalo OA (cần app secret, hỏi trước vì có thể tốn phí xét duyệt). Form Tạo đơn báo bao nhiêu shipper rảnh đã bật báo nền; máy chủ gửi thông báo đẩy khi phát đơn. Chỉ điền khu vực ở hai ô lấy và giao. Bắt buộc nhập **Nội dung / cần mua** (danh sách hàng shipper phải mua) cùng **SĐT người gửi** và **SĐT người nhận**. Shipper rảnh thấy khu vực và nội dung cần mua trên trang chấm công trước khi nhận; số điện thoại hiện sau khi nhận thành công (hoặc ngay khi được giao thẳng). Để thông tin khác về khách trong ghi chú riêng. Chỉ chủ, người phát và shipper nhận thành công có quyền xem số điện thoại và ghi chú. Ghi chú riêng bị ẩn khi hết hạn, được xóa trong lần ghi tiếp theo và không đưa vào báo cáo hay lời mời Zalo. Nội dung cần mua vẫn hiện trên đơn văn phòng và quản lý.
3. Cước khách trả trực tiếp cho shipper là thông tin riêng của đơn, không cộng vào COD hoặc tiền công do Ryo trả. Chọn phí theo số tiền, theo phần trăm cước khách trả hoặc chốt sau. Xem lại trước khi tạo đơn. Chọn **Sao chép tin Zalo** nếu muốn tự dán lời mời vào nhóm. Chỉ chia sẻ đường dẫn công khai, không gửi mã cá nhân vào nhóm.
4. Shipper mở trang chấm công, gõ tên đăng nhập ngắn (ví dụ shipper1, không phải họ tên) và mật khẩu. Bảng ca dùng nút lớn **Vào ca**, **Rảnh**, **Đi đơn ngoài**, **Nghỉ**, **Kết thúc ca** — không có dòng chú thích phụ. Khi rảnh hoặc đang giao đơn được phát, trang kiểm tra khoảng 8 giây một lần nếu đang hiển thị và có mạng. Có thể chọn nhận báo nền trên điện thoại tương thích theo hướng dẫn bên dưới. Chỉ thao tác sau khi dừng xe an toàn. Bấm **Nhận đơn** rồi xác nhận. Chỉ người đầu tiên được máy chủ xác nhận mới đi giao. Nếu mất mạng, bấm làm mới và kiểm tra đơn đang giao trước khi hành động.
5. Chủ xem người nhận tại Tạo đơn. Đơn đã nhận tiếp tục giao ngay cả khi qua hạn chờ. Shipper bấm **Hoàn tất** để trở lại Rảnh. Một đơn được ghi vào Đơn ngoài, tính hoa hồng theo cấu hình tại thời điểm hoàn tất. Không cần nhập lại số đơn. Nếu chọn tính phí sau, chủ vào Đơn ngoài đặt mức phí. Sau khi nhận tiền mới ghi đã thu. CSV chứa mã đơn, người phát và cước khách trả.
6. Hết hạn, thu hồi trước khi nhận hoặc hủy khi đang giao đều không tính phí. Trao đổi trước khi hủy để tránh giao trùng. Chủ (và quản lý có quyền tạo đơn) bấm **Sửa đơn** để đổi khu vực, nội dung, SĐT và phí khi đơn còn chờ nhận hoặc đang giao. **Xóa đơn** gỡ hẳn khỏi danh sách, không hoàn tác; đơn đang giao thì shipper trở lại rảnh. Muốn phát lại, bấm **Soạn lại** trên đơn đã kết thúc do hủy hoặc quá hạn. Kiểm tra phạm vi và nhập lại ghi chú riêng nếu cần.
7. Quản lý trên điện thoại (`/quan-ly`) mặc định được **Tạo đơn ngoài** trong nhóm mình: chọn shipper chạy đơn, đặt cước, phí và thu hồi đơn đang chờ. Muốn kết thúc đơn đã có người nhận cần thêm quyền **Hoàn tất đơn** hoặc **Hủy đơn**. Tắt quyền tạo đơn sẽ thu hồi các đơn quản lý đang chờ người nhận. Chủ và shipper vẫn có thể kết thúc đơn đã nhận.
8. Đơn do shipper tự tìm khách vẫn dùng **Đi đơn ngoài** và báo số đơn lúc quay lại. Các đơn phát hoạt động trong hai trang này, không tự tạo vận đơn ở hệ thống nhượng quyền.

Các tệp chính gồm `van-phong/dist/offers.js`, `shipper/driver/driver.js`, `shipper/driver/manager.js` và `shipper/worker/engine.mjs`. Kiểm thử tranh chấp khi nhận đơn và quyền truy cập tại `shipper/worker/offers.test.mjs`, luồng ba giao diện tại `ui-tests/offers.mjs`.

## Chuông báo và thứ tự nhận đơn

Khi phát đơn, cả chủ và quản lý đều có thể bỏ chọn **Ưu tiên shipper ít đơn**. Nếu bật, hệ thống tính số đơn Ryo và đơn ngoài đã hoàn tất, đã được ghi nhận từ 0 giờ hôm nay theo giờ Việt Nam. Đơn hủy không tính. Chỉ so sánh những người đang rảnh trong phạm vi đã chọn. Những người cùng ít đơn nhất được nhận trước 20 giây tính từ lúc phát. Hết thời gian hoặc không còn ai trong nhóm ưu tiên đang rảnh, mọi shipper rảnh trong phạm vi được nhận. Nếu tất cả bằng nhau, chỉ có một người rảnh hoặc bỏ chọn ưu tiên, đơn mở ngay. Máy chủ vẫn chỉ xác nhận một người nhận.

Shipper nên giữ mật khẩu riêng. Mở **Báo đơn mới** sau khi đăng nhập. Chọn **Bật chuông** và **Nghe thử**. Chuông phát trong thẻ đang mở, cần bật lại sau khi tải lại. Để nhận tin khi khóa máy, bật báo nền trên từng thiết bị.

- Android dùng Chrome. Mở đúng URL HTTPS trang shipper (origin `RYO_SHIPPER_ORIGIN`), tránh mở bên trong Zalo.
- Với iPhone hoặc iPad từ phiên bản 16.4, dùng Safari → Chia sẻ → Thêm vào Màn hình chính. Mở ứng dụng từ biểu tượng vừa thêm rồi đăng nhập.
- Chọn **Bật báo nền**, cho phép thông báo và bấm **Gửi thử**. Mỗi tài xế có thể thử một lần mỗi 30 giây. Kiểm tra trung tâm thông báo. Nếu bị chặn, xem quyền thông báo của trang, mạng, chế độ tập trung và tiết kiệm pin.
- Trong ca, để trạng thái **Rảnh** khi sẵn sàng. Tin trên màn hình khóa chỉ nhắc kiểm tra Ryo. Nhấn thông báo để mở trang, nhập lại tên và mật khẩu nếu cần. Đơn có thể đã được nhận hoặc hết hạn. Đợi máy chủ xác nhận đã nhận đơn rồi mới đi giao.
- Muốn tắt, bấm **Tắt báo nền**. Hãy đăng xuất khi dùng xong máy chung. Đổi mật khẩu hoặc khóa tài xế sẽ hủy các đăng ký phía máy chủ. Mỗi tài xế lưu tối đa ba thiết bị, thêm thiết bị tiếp theo sẽ thay thế thiết bị cũ nhất.

### Kỹ thuật thông báo

Bản chạy thử HTTP nội bộ không gửi Web Push. Khi triển khai cần HTTPS, hỗ trợ Service Worker tại gốc trang shipper và cho phép kết nối đến dịch vụ thông báo của trình duyệt. Máy chủ tạo cặp khóa VAPID riêng khi có người dùng đăng ký lần đầu và giữ trong vùng lưu trữ riêng của ứng dụng shipper. Giữ nguyên vùng lưu trữ khi nâng cấp để tránh yêu cầu đăng ký lại. Không đưa khóa, địa chỉ nhận thông báo hoặc dữ liệu thật vào mã nguồn. Subject VAPID lấy từ origin shipper (`RYO_SHIPPER_ORIGIN`) khi chạy `host.mjs`.

Thông báo sử dụng Web Push có mã hóa, không cần API OpenAI. Tệp `worker/alerts.mjs` trên máy chủ shipper kiểm tra mã, thiết bị và quyền nhận đơn. Người đã chọn nhận báo được thông báo theo lượt trong phạm vi phát. Máy chủ kiểm tra lại đơn còn mở và tài xế còn rảnh trước lượt sau. Tác vụ thứ hai dùng `waitUntil` nếu môi trường hỗ trợ, và có thể được xử lý ở lần cập nhật tiếp theo trong 90 giây đầu. Độ trễ phụ thuộc thiết bị, trình duyệt, mạng và dịch vụ chuyển tin. Tin đã chuyển đi có thể đến sau khi trạng thái đơn thay đổi. Không có đảm bảo mọi máy đều nhận được. Máy chủ vẫn kiểm tra quyền và thời hạn khi nhấn nhận.

Kiểm thử máy chủ và mã hóa nằm trong `shipper/tests/alerts.test.mjs`, `shipper/worker/webpush.test.mjs` và `shipper/worker/priority.test.mjs`. Các kiểm thử mô phỏng trình duyệt ở `ui-tests/alerts.mjs` và `ui-tests/release-race.mjs`. Những bài kiểm thử này không gửi tin thật.

## Phân quyền cho quản lý nhóm

1. Trong trang chủ sở hữu, mở **Điều hành shipper → Phân quyền** hoặc **#teams**. Thêm shipper ở Điều phối nếu chưa có ai. Chọn Thêm quản lý rồi nhập tên và đánh dấu shipper. Bạn có thể lấy danh sách một lần từ nhóm hoa hồng. Cách chia tiền và quyền điều phối được lưu riêng.
2. Quyền mặc định gồm giao đơn, đổi trạng thái, hoàn tất, **tạo đơn ngoài**, **sắp ca** và **thêm / khóa / xóa shipper**. Có thể tắt từng quyền hoặc chọn Chỉ xem. Xác nhận danh sách rồi đặt mật khẩu. Chủ sở hữu tự gửi tên nhóm và mật khẩu cho đúng quản lý. Không gửi vào nhóm hoặc đặt trong đường dẫn.
3. Mở /quan-ly trên trang shipper. Bản chạy thử dùng http://127.0.0.1:4311/quan-ly trên cùng máy tính. Đăng nhập quản lý bằng mã vừa cấp. Ngoài xem trạng thái nhóm, quản lý xếp ca (duyệt ngay), tạo đơn ngoài trong nhóm, thêm shipper (mã hiện một lần), khóa hoặc xóa khỏi nhóm. Không mở sổ tiền văn phòng. Đơn Ryo do quản lý giao cần chủ bổ sung cước, tiền công và COD ở mục Đơn & COD khi cần. Nhóm quản lý cũ chỉ có giao/đổi/hoàn tất được cấp thêm tạo đơn, sắp ca và quản shipper khi máy chủ đọc sổ.
4. Muốn chuyển shipper, bỏ người đó khỏi nhóm cũ rồi thêm vào nhóm mới. Một shipper chỉ thuộc một nhóm điều phối. Thu hồi mã không tự giải phóng các thành viên. Đổi mã sẽ vô hiệu hóa mã cũ. Dùng Đăng xuất khi dùng chung thiết bị. Máy này nhớ mã đến khi bấm Đăng xuất.
5. Màn hình quản lý tự làm mới mỗi 20 giây khi mở và có mạng. Máy chủ kiểm tra mã, quyền, thành viên và phiên bản dữ liệu trên từng yêu cầu. Màn hình cũ có thể còn hiển thị cho đến lần cập nhật tiếp theo. Nhật ký của chủ lưu tối đa 240 thay đổi phân quyền và thao tác điều phối gần nhất. Chỉ tài khoản chủ xác nhận các khoản thu, thanh toán và tiền công.

**Quyền xem hoa hồng cá nhân** mặc định tắt. Trong **Phân quyền → Chỉnh sửa**, chọn đúng người ở **Xem tổng hoa hồng cá nhân**, kiểm tra lại rồi lưu. Tên giống nhau không tự cấp quyền. Mục **Hoa hồng của tôi** của quản lý chỉ tổng hợp khoản đủ điều kiện hôm nay, tháng này và số chưa đối soát của các shipper đang hoạt động trong phạm vi nhóm với đúng người được liên kết. Số này có thể khác tổng lịch sử trong sổ chủ khi chuyển nhóm hoặc khóa tài xế. Chọn **Ngừng chia sẻ hoa hồng** để gỡ riêng quyền xem. Đổi mã nhóm đang hoạt động giữ quyền. Thu hồi mã sẽ xóa liên kết.

Mã giao diện chủ trong van-phong/dist/teams.js và mã trang quản lý trong shipper/driver/manager.js. Đường dẫn API /api/team chỉ phục vụ quản lý nhóm, /api/shipper phục vụ shipper, /api/manage yêu cầu chữ ký của máy chủ Văn phòng.

## Cách tính đơn ngoài

- Hệ thống dựa trên trạng thái và số đơn do shipper hoặc điều phối viên nhập. Không đo vị trí hoặc tự tra đơn trên cổng nhượng quyền.
- Chủ văn phòng cài hai mức **phí tự nhận** và **bảng giá cước theo km** ở **Điều hành shipper → Bảng giá**. Quản lý `/quan-ly` dùng bảng giá khi tạo đơn, không sửa bảng.
- Khi **Tạo đơn**, nhập số km để hiện cước từ bảng giá (khoảng từ–đến km hoặc giá gốc + mỗi km). Có thể sửa cước sau. **Tiền (₫)** cho phép nhập số tiền nguyên hoặc dùng nút nhanh theo hai mức phí tự nhận đã cài. **Phần trăm (%)** cần có cước khách trả shipper lớn hơn 0. Nhập từ 0 đến 100%, tối đa hai chữ số thập phân, dùng dấu phẩy hoặc dấu chấm. Tỷ lệ chỉ tính trên cước giao, không bao gồm COD. Phí được làm tròn đến đồng, từ nửa đồng làm tròn lên. Ví dụ cước 25.000 ₫ và phí 10% thì nộp Ryo 2.500 ₫, shipper còn 22.500 ₫.
- **Chốt sau** dành cho đơn chưa xác định mức phí. Khi giao xong, vào **Đơn ngoài → Sửa chuyến** để chọn lại tiền hoặc tỷ lệ theo cước ban đầu nếu có. Đơn miễn phí ghi 0, tách biệt với đơn chưa xác định phí. Đơn tự nhận do shipper tự báo số lượng dùng đúng hai mức phí đã cài ở Bảng giá. Chuyến có 0 đơn không tính hoa hồng.
- Hoa hồng phần trăm của quản lý tính trên phí nộp Ryo. Nếu chia số tiền cố định, mức thấp/cao khớp hai mức phí tự nhận hiện tại. Với số tiền khác, chủ đặt thêm mức chia ở **Hoa hồng**. Mức chia không vượt quá phí thu. Nếu chưa cài, phần chia của các chuyến này chờ xác nhận. Sau khi cài, áp dụng lại cho các chuyến chưa chốt.
- Chọn một số tiền cho mỗi mức phí hoặc tỷ lệ phần trăm. Hệ thống làm tròn tỷ lệ trên tổng của từng chuyến đến đồng. Mỗi chuyến lưu riêng người quản lý, cách tính và cách thu tại thời điểm kết thúc. Sửa thiết lập không tự đổi lịch sử. Có thể phân công lại chuyến chưa chốt.
- Nếu Ryo thu và trả sau thu, chỉ chốt hoa hồng trên các chuyến đã thu đủ. Nếu quản lý thu và giữ hoa hồng, khoản phải nộp lại cho Ryo bằng tổng phí đã thu trừ phần hoa hồng. Khi chọn trả ngay lúc xác nhận mức phí thì có thể phát sinh hoa hồng trước khi thu của shipper.
- Các thao tác ghi sổ không thực hiện chuyển tiền. Đợt đã chốt khóa mức chia. Kiểm tra số liệu trước khi xác nhận. Vai trò quản lý là người nhận hoa hồng trong sổ, không cấp quyền đăng nhập Văn phòng.
- Khoảng báo cáo theo giờ Việt Nam, căn cứ vào ngày kết thúc chuyến. Đơn giá công trong bảng chấm công là cấu hình riêng trên máy.

## Triển khai thật

Hai app Node: văn phòng (`OFFICE_PORT`, mặc định 4310) và shipper (`SHIPPER_PORT`, mặc định 4311). Mỗi bên một kho tệp trong `RYO_DATA_DIR` (không dùng R2 của ChatGPT Sites). Cùng một `FLEET_BRIDGE`. Đăng nhập văn phòng bằng `OFFICE_LOGIN_KEY` tại `/dang-nhap` — không đăng nhập ChatGPT.

Chủ **phải tự có** (agent không mua, không thuê):

1. **Hai tên miền (hoặc hai subdomain)** — ví dụ `van-phong.chi-nhanh.vn` và `shipper.chi-nhanh.vn`. Web Push bắt buộc HTTPS.
2. **Máy chủ** — VPS Linux với Node 22+, **hoặc** PC văn phòng (LAN `192.168.1.102`) nếu chỉ dùng trong mạng cửa hàng. Cổng 80/443 mở với VPS; với LAN thì máy chạy `host.mjs` phải bật và PC văn phòng mở được URL đó.
3. **DNS** — A (hoặc AAAA) trỏ hai tên miền về IP máy chủ. Sau đó TLS: file `TLS_CERT` + `TLS_KEY`, hoặc Caddy/nginx làm HTTPS rồi để Node lắng nghe nội bộ.

Các bước trên máy chủ, sau khi có miền + DNS + TLS:

1. `git clone` kho này, `node build.mjs`. Sao chép `.env.host.example` thành `.env`. Tạo `FLEET_BRIDGE` bằng `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` — cùng một giá trị cho cả hai app. Đặt `OFFICE_LOGIN_KEY` riêng, không trùng cầu. Không đưa `.env` vào Git, HTML, hay Zalo.
2. Điền `RYO_OFFICE_ORIGIN` và `RYO_SHIPPER_ORIGIN` đúng URL HTTPS (không đường dẫn). `node --env-file=.env host.mjs` chạy cả hai cổng; hoặc hai tiến trình `RYO_APP=office` và `RYO_APP=shipper`.
3. Văn phòng chỉ vào được sau `/dang-nhap`. Không tin header `oai-authenticated-user-id` do trình duyệt gửi. `/ma-nguon.zip` cùng nằm sau khóa chủ. Trang shipper mở công khai; mỗi người một mã cấp từ Điều phối.
4. `host.mjs` thay origin giả `*.ryo.local` trong bản dựng bằng hai origin thật. Không sửa tay hostname Sites cũ. Lệnh văn phòng → shipper ký HMAC theo `FLEET_BRIDGE`.
5. Thử với dữ liệu giả trước. Nhật ký điều phối nằm trong kho shipper, khóa `ryo/dispatch/v1/ledger.json`. Sao lưu cả `RYO_DATA_DIR`. CSV và gói mã nguồn không thay bản sao kho. Nếu còn sổ Sites cũ, kỹ thuật copy file ledger vào kho mới trước khi dùng thật. Cấp **mã shipper/quản lý mới**, không dùng mã bản thử.
6. Web Push cần HTTPS đúng tên miền shipper (subject VAPID). HTTP LAN (`RYO_ALLOW_HTTP=1` trên `192.168.1.102`) chỉ để mở trình duyệt thử, không chuông nền.
7. grok.bot / `server.mjs` / `npm start` là mẫu Grok Build, không phải sổ thật. `node local.mjs` vẫn là bản thử một máy.
8. Hướng dẫn OpenAI và Facebook tại van-phong/source/KET-NOI.md dành cho máy chủ nội dung tùy chọn. ChatGPT Plus không bao gồm phí API. Zalo cá nhân và thông báo Ryo vẫn sao chép thủ công.

Gói tải về dùng danh sách tệp trong van-phong/scripts/source-kit.mjs. Nếu bổ sung mô-đun mới, kiểm tra danh sách đó. Không thêm tệp môi trường thật, khóa, bản sao giao dịch hay thông tin khách vào gói.
