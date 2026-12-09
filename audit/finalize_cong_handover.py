import json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
draft=(root/'audit/logs/cong-handover-final-draft.md').read_text(encoding='utf-8')
draft=draft.replace('Bản nháp local; cohort mới đang chạy, chưa được dùng làm tuyên bố nghiệm thu đủ 30 lượt.',
    'Bàn giao ngày 09/12/2026. Đã hoàn tất 30/30 lượt chính thức lúc 01:58 (Asia/Saigon);\n9.000 bài nộp duy nhất, 0 mismatch/false TLE/system error khi chấm. Dữ liệu đã phát lại độc lập.')
old='CHƯA ĐIỀN KẾT QUẢ CUỐI: cohort mới `f951ff7` đang chạy pilot, chưa đủ 30 lượt.\nSau khi terminal, điền bảng 30 run và 6 group × 5 repeat từ export đã replay. Không dùng số liệu dự kiến.\nGiữ lịch sử trial không đạt và lý do ở `research/results`; không ghép 5 lượt trước đổi pagefile với 25 lượt sau.'
assert old in draft
summary=json.loads((root/'research/results/matrix-30-20261209/matrix-summary.json').read_text())
lines=['Đã hoàn tất đúng 30 lượt, 5 lần cho mỗi tổ hợp, tại commit đo `f951ff7`.',
'Đối soát 9.000 ID duy nhất, 9.000 terminal đúng fixture; không thiếu/trùng tuple, 0 mismatch,',
'0 false TLE, 0 system error khi chấm. Max sampler gap 12,498411s (<15s), max schedule lag 21ms (<1000ms).',
'Lỗi HTTP request và lỗi quan sát từng lượt được giữ trong raw/receipt, không gọi chúng là bằng 0.',
'', '| Kịch bản | Mode | p95 E2E (s), median [min–max] | Max pending median | Ready pod-phút median |',
'|---|---|---:|---:|---:|']
for profile in ['steady','late']:
 for mode in ['fixed','hpa','keda']:
  g=next(g for g in summary['groups'] if g['mode']==mode and g['profile']==profile);m=g['metrics'];p=m['e2e_p95_ms'];f=lambda v:f'{v:.3f}'.replace('.',',')
  lines.append('| '+('Tải đều' if profile=='steady' else 'Dồn cuối')+' | '+{'fixed':'Fixed','hpa':'CPU-HPA','keda':'KEDA'}[mode]+f" | {f(p['median']/1000)} [{f(p['min']/1000)}–{f(p['max']/1000)}] | {m['max_pending']['median']} | {f(m['ready_pod_minutes']['median'])} |")
lines.extend(['','Mỗi ô p95 là trung vị của 5 p95 theo lượt; không gộp 1.500 bài thành một mẫu lớn.',
'KEDA có median p95 thấp nhất ở tải dồn trong lab này, nhưng không tốt nhất ở tải đều.',
'Lượt CPU-HPA/late p95 534,678s vẫn được giữ nguyên; không loại lượt chậm để cải thiện kết luận.',
'`paired-differences.csv` giữ chênh lệch HPA/KEDA so fixed theo cùng profile/seed/repeat, chỉ mô tả.',
'Không kết luận ý nghĩa thống kê, production hoặc quan hệ nhân quả từ lab shared với n=5.',
'', 'Bốn lượt trước shutdown và 26 lượt sau phục hồi được nối theo protocol 30 gốc, không chạy lại lượt đạt.',
'Runtime memory, image/resources và toàn bộ invariant khớp; source bộ đo không đổi. Adapter chỉ lọc lịch còn thiếu.',
'Lượt chuẩn bị bị ngắt chưa nộp bài được lưu riêng, không tính là trial. Có lỗi task logon/finite TLS preflight',
'trước khi load được khởi chạy; đều được giữ trong lịch sử phục hồi.',
'Từ giữa lượt thứ 5 có thêm bộ đếm Monitor READ ONLY mỗi 15s theo yêu cầu người dùng; chưa chứng minh zero overhead.',
'Phân biệt quan sát phụ này với các cấu hình cố định đã so khớp; không khẳng định mọi nhiễu host đều được kiểm soát.',
'', 'Dữ liệu gọn, nguồn phục hồi và hướng dẫn phát lại: [matrix-30-20261209](../research/results/matrix-30-20261209/README_VI.md).',
'Hai pilot cùng phiên bản trước ma trận: [fixed/steady](../research/results/pilot-memory-fixed-steady-20261208/README_VI.md),',
'[KEDA/late](../research/results/pilot-memory-keda-late-20261208/README_VI.md). Pilot không tính vào 30 lượt.',
'Lịch sử lượt bị loại/gián đoạn vẫn ở research/results, gồm false TLE khi host cạn commit trong cohort cũ.',
'Không trộn 5 lượt thuộc cohort7df8209 trước đổi môi trường vào 30 lượt chính thức này.'])
draft=draft.replace(old,'\n'.join(lines))
draft=draft.replace('thí nghiệm đầy đủ chỉ bàn giao hoàn tất sau đủ 30 receipt đạt và CI cuối xanh.',
'''ma trận đã đủ 30 receipt đạt và phát lại offline. CI của commit bàn giao cuối được ghi trong GitHub Actions.

## 7. Các mốc và giới hạn bàn giao

Các commit đã push: `4cac7e4` Web; `f53dc44` bộ 30 bài; `b888e62` timeout/phiên;
`a9794e6` API bank/full sandbox; `6f5b3cf` near-limit/cleanup; `12bc1ec` danh mục 37 skip;
`6533453` sampler trong cluster; `5efc57e` launcher tách terminal; `7df8209` Git guard;
`f951ff7` phục hồi bộ nhớ, bảo vệ summary và công cụ phát lại. Commit đo vẫn là `f951ff7`,
không gán kết quả benchmark cho commit tài liệu tạo sau khi đo.

Công có thể dùng Web/API, 31 đề gồm 30 bài mới và corpus QA; dùng bộ số liệu 30 lượt cho báo cáo có nêu giới hạn.
Còn giới hạn: chưa browser/mobile visual E2E, logout chưa revoke JWT, memory maxRSS không hard per-test cgroup,
local lab dùng chung host, phục hồi sau shutdown và thay đổi Monitor phụ giữa lượt 5; không thay nghiệm thu production.
Mã hóa/Vault/OPA, khảo sát lớp và bài báo cần thống nhất người phụ trách, không tự coi đã hoàn thành.''')
assert 'CHƯA ĐIỀN' not in draft and 'Bản nháp' not in draft and '\ufffd' not in draft
(root/'docs/cong-handover.md').write_bytes(draft.encode('utf-8'))
print('Final structured Vietnamese handover written from real verified results.')
