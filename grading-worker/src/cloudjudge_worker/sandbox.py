"""Lớp bọc Isolate — chạy một chương trình trong sandbox và đọc kết quả.

Theo ADR-04 (research/spike-gvisor-isolate.md): Worker chạy trong Pod gVisor, Isolate dùng chế độ
KHÔNG cgroup (gVisor chỉ có cgroup v1, Isolate 2.x cần v2). Giới hạn đặt bằng rlimit:
  * --time / --wall-time    : thời gian CPU / thời gian thực
  * --mem                   : giới hạn bộ nhớ ẢO (RLIMIT_AS). Trong gVisor cần rộng hơn giới hạn
                              của đề (headroom) — MLE xác định sau bằng max-rss (xem grader.py)
  * --processes, --fsize    : số tiến trình, kích thước file ghi ra
Mỗi lần chạy dùng một box MỚI (--init/--cleanup) vì box dùng lại giữ thống kê của lần trước.
"""

from __future__ import annotations

import subprocess
import tempfile
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

ISOLATE_TIMEOUT_MARGIN_S = 10.0


class SandboxError(RuntimeError):
    """Lỗi của chính sandbox (không phải lỗi của bài nộp) -> verdict system_error."""


@dataclass(frozen=True, slots=True)
class Limits:
    cpu_time_s: float
    wall_time_s: float
    address_space_kb: int
    processes: int = 1
    file_size_kb: int = 1024

    def to_args(self) -> list[str]:
        return [
            f"--time={self.cpu_time_s:g}",
            f"--wall-time={self.wall_time_s:g}",
            f"--mem={self.address_space_kb}",
            f"--processes={self.processes}",
            f"--fsize={self.file_size_kb}",
        ]


@dataclass(frozen=True, slots=True)
class RunResult:
    status: str  # "OK" | "TO" | "RE" | "SG" | "XX" (theo meta của Isolate)
    exit_code: int | None
    exit_signal: int | None
    time_s: float
    wall_time_s: float
    max_rss_kb: int
    message: str | None


def parse_meta(text: str) -> RunResult:
    """Đọc file meta của Isolate (mỗi dòng 'key:value'). Thiếu 'status' nghĩa là chạy OK."""
    meta: dict[str, str] = {}
    for line in text.splitlines():
        key, sep, value = line.partition(":")
        if sep:
            meta[key.strip()] = value.strip()

    def as_int(key: str) -> int | None:
        return int(meta[key]) if key in meta else None

    return RunResult(
        status=meta.get("status", "OK"),
        exit_code=as_int("exitcode"),
        exit_signal=as_int("exitsig"),
        time_s=float(meta.get("time", "0")),
        wall_time_s=float(meta.get("time-wall", "0")),
        max_rss_kb=as_int("max-rss") or 0,
        message=meta.get("message"),
    )


class Box:
    """Một box Isolate đã --init. Dùng qua IsolateSandbox.box()."""

    def __init__(self, isolate_bin: str, box_id: int, root: Path) -> None:
        self._bin = isolate_bin
        self.box_id = box_id
        self.root = root  # thư mục /box nhìn từ bên ngoài

    def write(self, name: str, data: bytes, *, executable: bool = False) -> None:
        path = self._path(name)
        path.write_bytes(data)
        path.chmod(0o755 if executable else 0o644)

    def read(self, name: str, max_bytes: int) -> bytes | None:
        """Đọc tối đa max_bytes; trả None nếu file không tồn tại."""
        path = self._path(name)
        if not path.is_file():
            return None
        with path.open("rb") as fh:
            return fh.read(max_bytes)

    def size(self, name: str) -> int:
        path = self._path(name)
        return path.stat().st_size if path.is_file() else 0

    def run(
        self,
        argv: Sequence[str],
        limits: Limits,
        *,
        env: Mapping[str, str],
        stdin: str | None = None,
        stdout: str | None = None,
        stderr: str | None = None,
    ) -> RunResult:
        with tempfile.NamedTemporaryFile(prefix=f"isolate-meta-{self.box_id}-") as meta:
            cmd = [self._bin, f"--box-id={self.box_id}", f"--meta={meta.name}", *limits.to_args()]
            for key, value in env.items():
                cmd.append(f"--env={key}={value}")
            if stdin:
                cmd.append(f"--stdin={stdin}")
            if stdout:
                cmd.append(f"--stdout={stdout}")
            if stderr:
                cmd.append(f"--stderr={stderr}")
            cmd += ["--run", "--", *argv]
            try:
                proc = subprocess.run(  # noqa: S603
                    cmd,
                    capture_output=True,
                    timeout=limits.wall_time_s + ISOLATE_TIMEOUT_MARGIN_S,
                    check=False,
                )
            except subprocess.TimeoutExpired as exc:
                raise SandboxError(f"isolate không phản hồi (box {self.box_id})") from exc
            result = parse_meta(Path(meta.name).read_text(encoding="utf-8", errors="replace"))
        # exit code của isolate: 0 = OK, 1 = chương trình lỗi/hết giờ, 2 = lỗi nội bộ
        if proc.returncode not in (0, 1) or result.status == "XX":
            detail = result.message or proc.stderr.decode(errors="replace").strip()[:300]
            raise SandboxError(f"isolate lỗi nội bộ (box {self.box_id}): {detail}")
        return result

    def _path(self, name: str) -> Path:
        if "/" in name or name in {"", ".", ".."}:
            raise ValueError(f"tên file không hợp lệ trong box: {name!r}")
        return self.root / name


class IsolateSandbox:
    def __init__(self, isolate_bin: str = "/usr/local/bin/isolate") -> None:
        self._bin = isolate_bin

    def _call(self, *args: str) -> str:
        proc = subprocess.run(  # noqa: S603
            [self._bin, *args], capture_output=True, timeout=30, check=False
        )
        if proc.returncode != 0:
            err = proc.stderr.decode(errors="replace").strip()[:300]
            raise SandboxError(f"isolate {' '.join(args)}: {err}")
        return proc.stdout.decode().strip()

    @contextmanager
    def box(self, box_id: int) -> Iterator[Box]:
        """Box mới cho một lần chạy; luôn --cleanup khi xong (kể cả khi lỗi)."""
        self._call(f"--box-id={box_id}", "--cleanup")  # dọn box sót lại nếu Worker từng chết
        root = Path(self._call(f"--box-id={box_id}", "--init")) / "box"
        try:
            yield Box(self._bin, box_id, root)
        finally:
            self._call(f"--box-id={box_id}", "--cleanup")
