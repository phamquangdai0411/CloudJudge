# contracts/ — Hợp đồng dữ liệu Backend ↔ Grading Worker

Nguồn sự thật (single source of truth) cho định dạng thông điệp trao đổi qua hàng đợi Redis (xem `docs/worker-contract.md`).

| File | Hướng | List Redis |
|---|---|---|
| `grading-job.schema.json` | Backend → Worker | `cloudjudge:grading:pending` |
| `grading-result.schema.json` | Worker → Backend | `cloudjudge:grading:results` |
| `examples/*.json` | Ví dụ minh hoạ định dạng (không phải dữ liệu thực nghiệm) | — |

- Chuẩn: JSON Schema Draft 2020-12.
- Mọi thay đổi phá vỡ tương thích phải tăng `schema_version` và cập nhật `docs/worker-contract.md`.
- Worker (Python) kiểm tra bằng `jsonschema`; Backend (Giai đoạn 2) sẽ dùng cùng schema (Ajv) để kiểm tra trước khi publish và khi nhận kết quả.
