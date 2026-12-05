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
