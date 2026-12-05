"""Điểm vào của Grading Worker.

Giai đoạn 1: chỉ nạp và kiểm tra cấu hình + hợp đồng dữ liệu, KHÔNG kết nối Redis và
KHÔNG thực thi bất kỳ mã nguồn nào. Việc thực thi chỉ được bật khi sandbox (Isolate) đã được
kiểm chứng ở Giai đoạn 3 — xem research/sandbox-isolation.md.
"""

from __future__ import annotations

import logging
import sys

from . import __version__
from .config import ConfigError, WorkerSettings
from .contracts import JOB_SCHEMA, RESULT_SCHEMA, _validator

logger = logging.getLogger("cloudjudge_worker")


def main() -> int:
    try:
        settings = WorkerSettings.from_env()
    except ConfigError as exc:
        print(exc, file=sys.stderr)
        return 2

    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

    if settings.execution_enabled:
        logger.error(
            "WORKER_EXECUTION_ENABLED=true nhưng sandbox chưa được hiện thực/kiểm chứng. "
            "Từ chối khởi động để không thực thi mã không đáng tin cậy."
        )
        return 3

    # Nạp trước schema để phát hiện lỗi hợp đồng ngay khi khởi động
    for name in (JOB_SCHEMA, RESULT_SCHEMA):
        _validator(settings.contracts_dir.resolve(), name)

    logger.info(
        "CloudJudge worker %s (id=%s) khởi động ở chế độ khung — chưa nhận job.",
        __version__,
        settings.worker_id,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
