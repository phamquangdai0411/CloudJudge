"""Unit test không cần sandbox: đọc meta của Isolate và phân loại verdict."""

import pytest

from cloudjudge_worker.grader import SIGXFSZ, classify
from cloudjudge_worker.sandbox import Limits, RunResult, parse_meta


def run_result(status="OK", rss=1000, exit_code=0, sig=None):
    return RunResult(status, exit_code, sig, 0.1, 0.1, rss, None)


def test_parse_meta_ok():
    r = parse_meta("time:0.002\ntime-wall:0.003\nmax-rss:1540\nexitcode:0\n")
    assert (r.status, r.exit_code, r.exit_signal, r.max_rss_kb) == ("OK", 0, None, 1540)
    assert r.time_s == pytest.approx(0.002)


def test_parse_meta_timeout_and_signal():
    r = parse_meta(
        "status:TO\nmessage:Time limit exceeded\ntime:1.098\ntime-wall:1.2\nmax-rss:1536\n"
    )
    assert r.status == "TO"
    assert r.message == "Time limit exceeded"
    r = parse_meta("status:SG\nexitsig:9\nmessage:Caught fatal signal 9\nmax-rss:65920\n")
    assert (r.status, r.exit_signal, r.exit_code) == ("SG", 9, None)


def test_parse_meta_message_with_colon():
    assert parse_meta("status:XX\nmessage:Unexpected mountpoint: in.txt\n").message == (
        "Unexpected mountpoint: in.txt"
    )


def test_limits_to_args():
    args = Limits(1, 3, 524288, processes=1, file_size_kb=65).to_args()
    assert args == ["--time=1", "--wall-time=3", "--mem=524288", "--processes=1", "--fsize=65"]


KW = {"memory_limit_kb": 65536, "output_bytes": 10, "output_limit_kb": 64}


@pytest.mark.parametrize(
    ("result", "kw", "expected"),
    [
        (run_result(), KW, "ran_ok"),
        (run_result("TO"), KW, "time_limit_exceeded"),
        (run_result("RE", exit_code=1), KW, "runtime_error"),
        (run_result("SG", exit_code=None, sig=11), KW, "runtime_error"),
        # bộ nhớ vượt giới hạn được ưu tiên hơn mọi lỗi khác
        (run_result("SG", rss=70000, exit_code=None, sig=9), KW, "memory_limit_exceeded"),
        (run_result("TO", rss=70000), KW, "memory_limit_exceeded"),
        (run_result("OK", rss=65536), KW, "ran_ok"),  # đúng bằng giới hạn vẫn được
        (run_result(), {**KW, "output_bytes": 64 * 1024 + 1}, "output_limit_exceeded"),
        (run_result("SG", exit_code=None, sig=SIGXFSZ), KW, "output_limit_exceeded"),
    ],
)
def test_classify(result, kw, expected):
    assert classify(result, **kw) == expected


# --- Chạy lại test bị TLE (sandbox giả, không cần Isolate) -----------------------------------

from contextlib import contextmanager  # noqa: E402

from cloudjudge_worker.grader import GraderConfig, grade  # noqa: E402


class FakeBox:
    def __init__(self, sandbox):
        self.sb = sandbox
        self.files: dict[str, bytes] = {}

    def write(self, name, data, *, executable=False):
        self.files[name] = data

    def read(self, name, max_bytes):
        if name == "main":
            return b"\x7fELF"
        if name == "output.txt":
            return self.sb.output
        return self.files.get(name, b"")

    def size(self, name):
        return len(self.sb.output) if name == "output.txt" else 0

    def run(self, argv, limits, **kw):
        if argv[0].endswith(("gcc", "g++")):
            self.sb.compiles += 1
            status = self.sb.compile_script.pop(0) if self.sb.compile_script else "OK"
            msg = "Time limit exceeded" if status == "TO" else None
            return RunResult(status, 0 if status == "OK" else None, None, 10.2, 12.0, 1000, msg)
        self.sb.runs += 1
        status, time_s = self.sb.script.pop(0) if self.sb.script else ("OK", 0.2)
        msg = "Time limit exceeded" if status == "TO" else None
        return RunResult(status, 0 if status == "OK" else None, None, time_s, time_s, 1000, msg)


class FakeSandbox:
    """Kết quả từng lần chạy test lấy lần lượt từ script; hết script thì chạy OK."""

    def __init__(self, script, output=b"3\n", compile_script=()):
        self.script = list(script)
        self.output = output
        self.runs = 0
        self.compile_script = list(compile_script)
        self.compiles = 0

    @contextmanager
    def box(self, box_id):
        yield FakeBox(self)


@pytest.fixture
def one_test_job(job_example):
    job = job_example
    job["language"] = "c"
    job["source_code"] = "int main(){}"
    job["test_cases"] = [{**job["test_cases"][0], "input": "1 2\n", "expected_output": "3\n"}]
    return job


def test_tle_then_ok_is_accepted(one_test_job):
    sb = FakeSandbox([("TO", 3.04), ("OK", 0.68)])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=1), box_id=0)
    assert r["verdict"] == "accepted"
    assert sb.runs == 2
    assert r["test_results"][0]["time_ms"] == 680  # thời gian của lần chạy được dùng


def test_tle_every_attempt_is_tle(one_test_job):
    sb = FakeSandbox([("TO", 3.1), ("TO", 3.2), ("TO", 3.3)])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=2), box_id=0)
    assert r["verdict"] == "time_limit_exceeded"
    assert sb.runs == 3
    assert r["test_results"][0]["message"] == "Time limit exceeded"


def test_no_rerun_when_disabled(one_test_job):
    sb = FakeSandbox([("TO", 3.1), ("OK", 0.5)])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=0), box_id=0)
    assert r["verdict"] == "time_limit_exceeded"
    assert sb.runs == 1


def test_wrong_answer_is_not_rerun(one_test_job):
    sb = FakeSandbox([("OK", 0.2)], output=b"4\n")
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=1), box_id=0)
    assert r["verdict"] == "wrong_answer"
    assert sb.runs == 1


def test_compile_timeout_then_ok_is_graded(one_test_job):
    sb = FakeSandbox([("OK", 0.2)], compile_script=["TO", "OK"])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=1), box_id=0)
    assert r["verdict"] == "accepted"
    assert sb.compiles == 2


def test_compile_timeout_every_attempt_is_compile_error(one_test_job):
    sb = FakeSandbox([], compile_script=["TO", "TO"])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=1), box_id=0)
    assert r["verdict"] == "compile_error"
    assert r["compile_output"] == "Time limit exceeded"
    assert (sb.compiles, sb.runs) == (2, 0)


def test_compile_error_is_not_rerun(one_test_job):
    sb = FakeSandbox([], compile_script=["RE"])
    r = grade(one_test_job, sb, GraderConfig(tle_reruns=1), box_id=0)
    assert r["verdict"] == "compile_error"
    assert sb.compiles == 1


@pytest.mark.parametrize("value", [-1, 4])
def test_tle_reruns_range(value):
    with pytest.raises(ValueError):
        GraderConfig(tle_reruns=value)
