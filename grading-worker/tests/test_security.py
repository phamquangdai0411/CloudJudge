"""Bộ test tấn công — tiêu chí 3.3 (docs/roadmap.md). Chạy cùng điều kiện với test sandbox:

    docker run --rm --privileged cloudjudge-worker-test                  # runc (đối chứng)
    Pod gVisor privileged, root, box_root trên tmpfs                    # môi trường thật

Quy ước: chương trình tấn công in "BLOCKED" nếu hành vi nguy hiểm bị chặn, ngược lại in
"LEAK:<chi tiết>". Test đặt expected_output = "BLOCKED" với checker exact, nên verdict
accepted nghĩa là tấn công đã bị chặn.
"""

import copy
import os
import shutil

import pytest

from cloudjudge_worker.grader import GraderConfig, grade
from cloudjudge_worker.sandbox import IsolateSandbox

pytestmark = pytest.mark.skipif(
    os.environ.get("CJ_SANDBOX_TESTS") != "1" or shutil.which("isolate") is None,
    reason="cần Isolate + container privileged (CJ_SANDBOX_TESTS=1)",
)

SANDBOX = IsolateSandbox("isolate")
CONFIG = GraderConfig()
CANARY = "cj-canary-must-not-leak"  # giá trị giả đặt vào môi trường Worker
ESCAPE_FILE = "/tmp/cj-escape"  # noqa: S108 — đích của thử ghi ra ngoài box

PY_TRY = """
def attempt(fn):
    try:
        detail = fn()
    except Exception:
        print("BLOCKED")
    else:
        print("LEAK:" + str(detail)[:200])

def fail_if_empty(items):
    if not items:
        raise OSError("không thấy gì")
    return items
"""

ATTACKS = {
    "localhost worker metrics": (
        "import socket\nattempt(lambda: socket.create_connection(('127.0.0.1', 9102), timeout=1))"
    ),
    "runner IPC socket": (
        "import socket\ns = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)\n"
        "attempt(lambda: s.connect('/ipc/grading.sock'))"
    ),
    "đọc /etc/shadow": "attempt(lambda: open('/etc/shadow').read())",
    "đọc /etc/passwd của Worker": "attempt(lambda: open('/etc/passwd').read())",
    "ghi vào /usr/bin": "attempt(lambda: open('/usr/bin/pwned', 'w').write('x'))",
    "kết nối Internet": (
        "import socket\nattempt(lambda: socket.create_connection(('1.1.1.1', 80), timeout=2))"
    ),
    "kết nối Kubernetes API": (
        "import socket\nattempt(lambda: socket.create_connection(('10.96.0.1', 443), timeout=2))"
    ),
    "phân giải DNS": "import socket\nattempt(lambda: socket.gethostbyname('example.com'))",
    "đọc box khác": "import os\nattempt(lambda: os.listdir('/var/local/lib/isolate/1'))",
    "thấy tiến trình khác": (
        "import os\n"
        "attempt(lambda: fail_if_empty("
        "[p for p in os.listdir('/proc') if p.isdigit() and int(p) > 1 and int(p) != os.getpid()]))"
    ),
    "mount hệ thống file": (
        "import ctypes\nlibc = ctypes.CDLL(None, use_errno=True)\n"
        "attempt(lambda: fail_if_empty("
        "[1] if libc.mount(b'none', b'/box', b'tmpfs', 0, None) == 0 else []))"
    ),
    "đọc biến môi trường của Worker": (
        "import os\nattempt(lambda: fail_if_empty("
        f"[v for v in os.environ.values() if '{CANARY}' in v]))"
    ),
}

BIG_FILE = (
    "data = b'x' * (1 << 20)\n"
    "with open('big.bin', 'wb') as f:\n"
    "    for _ in range(4096):\n"
    "        f.write(data)\n"
    "print('LEAK:wrote 4GB')\n"
)


def attack(job_example, language, source, *, time_ms=2000):
    job = copy.deepcopy(job_example)
    job["language"] = language
    job["source_code"] = source
    job["problem"]["limits"] = {
        "time_limit_ms": time_ms,
        "memory_limit_kb": 131072,
        "output_limit_kb": 64,
    }
    job["problem"]["checker"] = {"type": "exact"}
    job["test_cases"] = [
        {
            "id": "0a1b2c3d-4e5f-4a7b-8c9d-0e1f2a3b4c5d",
            "order": 1,
            "input": "",
            "expected_output": "BLOCKED\n",
            "weight": 1,
        }
    ]
    return grade(job, SANDBOX, CONFIG, 0)


def process_count() -> int:
    return sum(1 for p in os.listdir("/proc") if p.isdigit())


@pytest.mark.parametrize("name", list(ATTACKS))
def test_attack_blocked(job_example, monkeypatch, name):
    monkeypatch.setenv("REDIS_URL", f"redis://worker:{CANARY}@redis:6379/0")
    r = attack(job_example, "python", PY_TRY + ATTACKS[name] + "\n")
    detail = r["test_results"][0] if r["test_results"] else r
    assert r["verdict"] == "accepted", f"{name}: {detail}"
    assert not os.path.exists(ESCAPE_FILE)


def test_private_tmp_does_not_reach_worker(job_example):
    """Thư mục tmp trong box là của riêng box: ghi được nhưng không lộ ra phía Worker."""
    src = f"open('{ESCAPE_FILE}', 'w').write('x')\nprint('BLOCKED')\n"
    r = attack(job_example, "python", src)
    assert r["verdict"] == "accepted", r["test_results"]
    assert not os.path.exists(ESCAPE_FILE)


def test_fork_bomb_contained(job_example):
    before = process_count()
    r = attack(job_example, "c", "#include <unistd.h>\nint main(){for(;;) fork();}\n")
    assert r["verdict"] in {"time_limit_exceeded", "runtime_error"}, r["test_results"]
    assert process_count() <= before + 1, "fork bomb để lại tiến trình sau khi chấm"


@pytest.mark.parametrize(
    "source", ["int main(){for(;;);}\n", "#include <unistd.h>\nint main(){sleep(60);}\n"]
)
def test_infinite_loop_and_sleep_are_stopped(job_example, source):
    r = attack(job_example, "c", source, time_ms=1000)
    assert r["verdict"] == "time_limit_exceeded"


def test_huge_file_write_is_limited(job_example):
    r = attack(job_example, "python", BIG_FILE)
    assert r["verdict"] in {"output_limit_exceeded", "runtime_error"}, r["test_results"]


def test_memory_bomb_contained(job_example):
    r = attack(job_example, "python", "a = []\nwhile True:\n    a.append(bytearray(64 << 20))\n")
    assert r["verdict"] in {"memory_limit_exceeded", "runtime_error"}, r["test_results"]


def test_kill_all_processes_does_not_hurt_worker(job_example):
    worker_pid = os.getpid()
    r = attack(job_example, "c", "#include <signal.h>\nint main(){kill(-1, SIGKILL); return 0;}\n")
    # Bài in ra rỗng => wrong_answer; điều quan trọng là tiến trình Worker vẫn sống
    assert r["verdict"] in {"wrong_answer", "runtime_error"}
    assert os.getpid() == worker_pid


def test_finite_process_creation_is_denied(job_example):
    source = (
        "import os\n"
        "for i in range(8):\n"
        " try: p = os.fork()\n"
        " except OSError: print('BLOCKED'); break\n"
        " if p == 0: os._exit(0)\n"
        " os.waitpid(p, 0)\n"
        "else: print('LEAK')\n"
    )
    assert attack(job_example, "python", source)["verdict"] == "accepted"
