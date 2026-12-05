"""Reaper TẠM — chỉ để kiểm chứng tiêu chí 3.4 ở phía Worker.

Reaper thật thuộc Backend (phần việc của Công), theo docs/worker-contract.md mục 1.3:
quét processing:*, khóa nào không còn heartbeat:<id> thì trả các job về pending.
File này chạy bằng user Redis `backend` (user `worker` không có quyền SCAN/EXISTS).
"""

from __future__ import annotations

from typing import Any

from cloudjudge_worker.config import QueueKeys


def reap(backend: Any, keys: QueueKeys) -> int:
    moved = 0
    prefix = keys.processing_prefix + ":"
    for key in backend.scan_iter(match=prefix + "*"):
        name = key.decode() if isinstance(key, bytes) else key
        worker_id = name[len(prefix) :]
        if backend.exists(keys.heartbeat(worker_id)):
            continue  # Worker còn sống
        # RIGHT -> RIGHT: trả về đầu hàng (BLMOVE lấy từ RIGHT) để được chấm trước
        while backend.lmove(name, keys.pending, "RIGHT", "RIGHT") is not None:
            moved += 1
    return moved
