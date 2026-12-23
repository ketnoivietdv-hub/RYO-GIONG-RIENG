# Ryo Giồng Riềng

Hai ứng dụng Node: **Văn phòng** và **Shipper / Quản lý**. Giao diện tiếng Việt. Không host trên ChatGPT Sites.

| Việc | Lệnh |
|---|---|
| Thử trên một máy (số liệu mẫu) | `node build.mjs` rồi `node local.mjs` |
| Host độc lập (kho tệp + `FLEET_BRIDGE`) | Sao chép `.env.host.example` → `.env`, điền khóa, rồi `node --env-file=.env host.mjs` |
| Kiểm tra | `node check.mjs` |

Mẫu grok.bot (`server.mjs`) **không** phải bản chạy hàng ngày.

Chủ còn phải có **tên miền**, **máy chủ (VPS hoặc PC văn phòng)**, và **DNS + HTTPS**. Agent không mua hộ. Chi tiết: [HUONG-DAN.md](HUONG-DAN.md) · mở nhanh: [DOC-TRUOC.txt](DOC-TRUOC.txt).
