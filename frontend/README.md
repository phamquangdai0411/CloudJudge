# frontend/ — CloudJudge Web UI

React 19 + TypeScript 5.9 + Vite 8 + Tailwind CSS 4.

## Lệnh

```bash
npm run dev -w frontend        # http://localhost:5173, proxy /api → http://localhost:4000
npm run build -w frontend      # tsc -b && vite build → dist/
npm run preview -w frontend    # phục vụ bản build tại :4173
npm run test -w frontend       # Vitest + Testing Library (jsdom)
npm run lint -w frontend       # oxlint
```

## Cấu trúc

```
src/
├── App.tsx                     # Trang tổng quan (GĐ1)
├── components/BackendStatus.tsx# Thẻ trạng thái gọi thật GET /api/v1/health
├── lib/api.ts                  # API client, kiểm tra kiểu phản hồi
└── test/setup.ts               # Cấu hình jest-dom cho Vitest
```

## Biến môi trường

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | Được nhúng vào bundle — **không đặt secret** |
| `VITE_DEV_API_PROXY` | `http://localhost:4000` | Chỉ dùng khi chạy `vite` dev server |

## Kế hoạch

- GĐ2: React Router, trang đăng nhập/đăng ký, danh sách bài tập (tìm kiếm, lọc độ khó).
- GĐ4: Monaco Editor (`@monaco-editor/react`), trang nộp bài & kết quả, lịch sử nộp.
- GĐ5: Dashboard giảng viên/quản trị.
