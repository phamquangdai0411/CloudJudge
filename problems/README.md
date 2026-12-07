# problems/ — Đề bài mẫu

Mỗi đề là một thư mục:

```
<slug>/
├── problem.yaml     # Metadata, giới hạn, checker, danh sách test
├── statement.md     # Đề bài (Markdown, tiếng Việt)
└── tests/           # NN.in / NN.out
```

`problem.yaml` (định dạng v1):

| Trường | Ý nghĩa |
|---|---|
| `slug` | Định danh `[a-z0-9-]`, khớp `problems.slug` |
| `difficulty` | `easy` / `medium` / `hard` |
| `allowed_languages` | Tập con của `c`, `cpp`, `python` |
| `limits` | `time_limit_ms`, `memory_limit_kb`, `output_limit_kb` (cùng miền giá trị với DB và contract) |
| `checker.type` | `exact` / `token` / `float` (+ `float_tolerance`) |
| `tests[]` | `order`, `input`, `output`, `weight`, `sample` (hiển thị cho sinh viên) |

Giai đoạn 2 sẽ có lệnh import thư mục đề vào PostgreSQL.

| Đề | Độ khó |
|---|---|
| `sample-sum` — Tổng hai số | easy |
