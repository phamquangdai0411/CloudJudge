"""Chấm một GradingJob: biên dịch, chạy từng test trong sandbox, so output, tổng hợp kết quả.

Quy tắc phân loại một test (docs/worker-contract.md, mục 4.2), theo thứ tự ưu tiên:
  1. max-rss > memory_limit_kb               -> memory_limit_exceeded
  2. Isolate báo TO (CPU hoặc wall time)      -> time_limit_exceeded
  3. Output vượt output_limit_kb / SIGXFSZ    -> output_limit_exceeded
  4. Isolate báo RE/SG (exit != 0, tín hiệu)  -> runtime_error
  5. Checker sai                              -> wrong_answer, ngược lại accepted

Chạy lại test bị TLE (GraderConfig.tle_reruns): trong gVisor, "CPU time" mà Isolate đọc được
tính cả lúc host giành CPU của sandbox (đo 2026-12-05: host bị chiếm 2 luồng -> CPU time của cùng
chương trình tăng ~3x, còn chạy native thì CPU time không đổi — research/spike-gvisor-isolate.md).
Khi nhiều Worker tranh CPU, bài đúng có thể bị TLE. Test chỉ bị kết luận TLE khi MỌI lần chạy
đều TLE.

Bước biên dịch cũng vậy: đo 2026-12-06 (load-tests, 5 Worker trên 2 vCPU), biên dịch một chương
trình C++ 3 dòng bình thường tốn ~1 s nhưng chạm giới hạn CPU 10 s / wall 20 s -> bài đúng bị
chấm compile_error. Giới hạn biên dịch nới lên CPU 30 s / wall 60 s và biên dịch bị TO được chạy lại
(cùng số lần tle_reruns); chỉ kết luận compile_error khi mọi lần đều quá thời gian.
"""

from __future__ import annotations

import logging
import signal
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from .checker import check
from .sandbox import IsolateSandbox, Limits, RunResult, SandboxError
from .verdict import CaseOutcome, summarize

COMPILE_OUTPUT_MAX = 8192
MESSAGE_MAX = 1024
SIGXFSZ = int(signal.SIGXFSZ)
MAX_TLE_RERUNS = 3

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class Language:
    source_name: str
    compile_argv: tuple[str, ...] | None
    artifact: str  # file mang từ box biên dịch sang box chạy test
    run_argv: tuple[str, ...]


def languages(python_bin: str) -> dict[str, Language]:
    return {
        "c": Language(
            "main.c",
            ("/usr/bin/gcc", "-O2", "-std=gnu17", "-pipe", "-o", "main", "main.c", "-lm"),
            "main",
            ("./main",),
        ),
        "cpp": Language(
            "main.cpp",
            ("/usr/bin/g++", "-O2", "-std=gnu++20", "-pipe", "-o", "main", "main.cpp"),
            "main",
            ("./main",),
        ),
        "python": Language(
            "main.py",
            # "Biên dịch" Python = kiểm tra cú pháp, để lỗi cú pháp ra compile_error như C/C++
            (
                python_bin,
                "-B",
                "-c",
                "import ast; ast.parse(open('main.py','rb').read(),'main.py')",
            ),
            "main.py",
            (python_bin, "-B", "main.py"),
        ),
    }


@dataclass(frozen=True, slots=True)
class GraderConfig:
    python_bin: str = "/usr/local/bin/python3"
    # gVisor cần thêm bộ nhớ ẢO để nạp chương trình (đo: 128 MB chưa đủ, 256 MB đủ)
    address_space_headroom_kb: int = 262_144
    compile_limits: Limits = field(
        default_factory=lambda: Limits(
            cpu_time_s=30,
            wall_time_s=60,
            address_space_kb=1_048_576,
            processes=64,
            file_size_kb=65_536,
        )
    )
    env: Mapping[str, str] = field(
        default_factory=lambda: {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8"}
    )
    # Số lần chạy lại một test bị TLE trước khi kết luận TLE (xem docstring module)
    tle_reruns: int = 1

    def __post_init__(self) -> None:
        if not 0 <= self.tle_reruns <= MAX_TLE_RERUNS:
            raise ValueError(f"tle_reruns phải trong 0..{MAX_TLE_RERUNS}")


@dataclass(frozen=True, slots=True)
class TestResult:
    test_case_id: str
    order: int
    verdict: str
    time_ms: int | None
    memory_kb: int | None
    exit_code: int | None = None
    signal: int | None = None
    message: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "test_case_id": self.test_case_id,
            "order": self.order,
            "verdict": self.verdict,
            "time_ms": self.time_ms,
            "memory_kb": self.memory_kb,
            "exit_code": self.exit_code,
            "signal": self.signal,
            "message": self.message,
        }


def classify(
    result: RunResult, *, memory_limit_kb: int, output_bytes: int, output_limit_kb: int
) -> str:
    """Verdict của MỘT test, trước khi chạy checker ('ran_ok' = cần so output)."""
    if result.max_rss_kb > memory_limit_kb:
        return "memory_limit_exceeded"
    if result.status == "TO":
        return "time_limit_exceeded"
    if output_bytes > output_limit_kb * 1024 or result.exit_signal == SIGXFSZ:
        return "output_limit_exceeded"
    if result.status in {"RE", "SG"}:
        return "runtime_error"
    return "ran_ok"


def _truncate(text: str | None, limit: int) -> str | None:
    if text is None:
        return None
    return text if len(text) <= limit else text[: limit - 3] + "..."


def grade(
    job: Mapping[str, Any], sandbox: IsolateSandbox, config: GraderConfig, box_id: int
) -> dict[str, Any]:
    """Trả về các trường của sự kiện completed (chưa gồm envelope job_id/worker_id/thời gian).

    SandboxError được bắt ở đây và chuyển thành verdict system_error.
    """
    try:
        return _grade(job, sandbox, config, box_id)
    except SandboxError as exc:
        return {
            "verdict": "system_error",
            "score": 0,
            "passed_count": 0,
            "total_count": len(job["test_cases"]),
            "max_time_ms": None,
            "max_memory_kb": None,
            "compile_output": None,
            "system_message": _truncate(str(exc), 2048),
            "test_results": [],
        }


def _grade(
    job: Mapping[str, Any], sandbox: IsolateSandbox, config: GraderConfig, box_id: int
) -> dict[str, Any]:
    lang = languages(config.python_bin)[job["language"]]
    limits_spec = job["problem"]["limits"]
    checker_spec = job["problem"]["checker"]
    tests = sorted(job["test_cases"], key=lambda t: t["order"])

    # 1. Biên dịch
    with sandbox.box(box_id) as box:
        box.write(lang.source_name, job["source_code"].encode())
        compile_output: str | None = None
        if lang.compile_argv is not None:
            attempts = 1 + config.tle_reruns
            for attempt in range(1, attempts + 1):
                res = box.run(
                    lang.compile_argv, config.compile_limits, env=config.env, stderr="compile.txt"
                )
                if res.status != "TO" or attempt == attempts:
                    break
                logger.warning(
                    "Job %s: biên dịch quá thời gian (lần %d, %.1f s), chạy lại",
                    job.get("job_id"),
                    attempt,
                    res.time_s,
                )
            raw = box.read("compile.txt", COMPILE_OUTPUT_MAX * 4) or b""
            compile_output = _truncate(raw.decode(errors="replace"), COMPILE_OUTPUT_MAX) or None
            if res.status != "OK":
                skipped = [
                    TestResult(t["id"], t["order"], "skipped", None, None).to_dict() for t in tests
                ]
                return {
                    "verdict": "compile_error",
                    "score": 0,
                    "passed_count": 0,
                    "total_count": len(tests),
                    "max_time_ms": None,
                    "max_memory_kb": None,
                    "compile_output": compile_output or _truncate(res.message, COMPILE_OUTPUT_MAX),
                    "system_message": None,
                    "test_results": skipped,
                }
        artifact = box.read(lang.artifact, 256 * 1024 * 1024)
        if artifact is None:
            raise SandboxError(f"không tìm thấy {lang.artifact} sau khi biên dịch")

    # 2. Chạy từng test trong box mới
    memory_limit_kb = int(limits_spec["memory_limit_kb"])
    output_limit_kb = int(limits_spec["output_limit_kb"])
    cpu_s = int(limits_spec["time_limit_ms"]) / 1000
    run_limits = Limits(
        cpu_time_s=cpu_s,
        wall_time_s=cpu_s * 2 + 1,
        address_space_kb=memory_limit_kb + config.address_space_headroom_kb,
        processes=1,
        file_size_kb=output_limit_kb + 1,
    )

    results: list[TestResult] = []
    for test in tests:
        attempts = 1 + config.tle_reruns
        for attempt in range(1, attempts + 1):
            res, verdict = _run_test(
                sandbox,
                box_id,
                lang,
                artifact,
                test,
                run_limits,
                config.env,
                limits_spec,
                checker_spec,
            )
            if verdict != "time_limit_exceeded" or attempt == attempts:
                break
        if attempt > 1:
            logger.info(
                "Job %s test %s: chạy %d lần vì TLE -> %s (time %.3f s)",
                job.get("job_id"),
                test["order"],
                attempt,
                verdict,
                res.time_s,
            )
        results.append(
            TestResult(
                test_case_id=test["id"],
                order=test["order"],
                verdict=verdict,
                time_ms=round(res.time_s * 1000),
                memory_kb=res.max_rss_kb,
                exit_code=res.exit_code,
                signal=res.exit_signal,
                message=_truncate(res.message, MESSAGE_MAX)
                if verdict not in {"accepted", "wrong_answer"}
                else None,
            )
        )

    summary = summarize(
        [
            CaseOutcome(r.order, r.verdict, int(t["weight"]), r.time_ms, r.memory_kb)
            for r, t in zip(results, tests, strict=True)
        ]
    )
    return {
        "verdict": summary.verdict,
        "score": summary.score,
        "passed_count": summary.passed_count,
        "total_count": summary.total_count,
        "max_time_ms": summary.max_time_ms,
        "max_memory_kb": summary.max_memory_kb,
        "compile_output": compile_output,
        "system_message": None,
        "test_results": [r.to_dict() for r in results],
    }


def _run_test(
    sandbox: IsolateSandbox,
    box_id: int,
    lang: Language,
    artifact: bytes,
    test: Mapping[str, Any],
    run_limits: Limits,
    env: Mapping[str, str],
    limits_spec: Mapping[str, Any],
    checker_spec: Mapping[str, Any],
) -> tuple[RunResult, str]:
    """Chạy MỘT test trong box mới; trả (kết quả Isolate, verdict của test)."""
    memory_limit_kb = int(limits_spec["memory_limit_kb"])
    output_limit_kb = int(limits_spec["output_limit_kb"])
    with sandbox.box(box_id) as box:
        box.write(lang.artifact, artifact, executable=lang.artifact == "main")
        box.write("input.txt", test["input"].encode())
        res = box.run(
            ("/usr/local/bin/cj-run", *lang.run_argv),
            run_limits,
            env=env,
            stdin="input.txt",
            stdout="output.txt",
            stderr="/dev/null",
        )
        verdict = classify(
            res,
            memory_limit_kb=memory_limit_kb,
            output_bytes=box.size("output.txt"),
            output_limit_kb=output_limit_kb,
        )
        if verdict == "ran_ok":
            actual = (box.read("output.txt", output_limit_kb * 1024) or b"").decode(
                errors="replace"
            )
            ok = check(
                checker_spec["type"],
                test["expected_output"],
                actual,
                checker_spec.get("float_tolerance"),
            )
            verdict = "accepted" if ok else "wrong_answer"
    return res, verdict
