"""Test tích hợp: chấm thật trong Isolate. Chỉ chạy trong image test (CJ_SANDBOX_TESTS=1):

docker build -f grading-worker/Dockerfile --target test -t cloudjudge-worker-test .
docker run --rm --privileged cloudjudge-worker-test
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

BOX_ID = 0
SANDBOX = IsolateSandbox("isolate")
CONFIG = GraderConfig()

SUM = {
    "c": '#include <stdio.h>\nint main(){long a,b;scanf("%ld %ld",&a,&b);printf("%ld\\n",a+b);}\n',
    "cpp": "#include <iostream>\nint main(){long a,b;std::cin>>a>>b;std::cout<<a+b<<'\\n';}\n",
    "python": "a, b = map(int, input().split())\nprint(a + b)\n",
}


def make_job(job_example, language, source, *, time_ms=1000, mem_kb=65536, out_kb=64, tests=None):
    job = copy.deepcopy(job_example)
    job["language"] = language
    job["source_code"] = source
    job["problem"]["limits"] = {
        "time_limit_ms": time_ms,
        "memory_limit_kb": mem_kb,
        "output_limit_kb": out_kb,
    }
    job["test_cases"] = tests or [
        {
            "id": f"0a1b2c3d-4e5f-4a7b-8c9d-0e1f2a3b4c{i:02d}",
            "order": i,
            "input": f"{i} {i * 10}\n",
            "expected_output": f"{i * 11}\n",
            "weight": 1,
        }
        for i in (1, 2, 3)
    ]
    return job


def run(job):
    return grade(job, SANDBOX, CONFIG, BOX_ID)


@pytest.mark.parametrize("language", ["c", "cpp", "python"])
def test_accepted(job_example, language):
    r = run(make_job(job_example, language, SUM[language]))
    assert r["verdict"] == "accepted", r
    assert (r["score"], r["passed_count"], r["total_count"]) == (100, 3, 3)
    assert all(t["time_ms"] is not None and t["memory_kb"] > 0 for t in r["test_results"])


def test_wrong_answer_partial_score(job_example):
    src = "a, b = map(int, input().split())\nprint(a + b if a != 2 else 0)\n"
    r = run(make_job(job_example, "python", src))
    assert r["verdict"] == "wrong_answer"
    assert [t["verdict"] for t in r["test_results"]] == ["accepted", "wrong_answer", "accepted"]
    assert r["score"] == pytest.approx(66.67)


@pytest.mark.parametrize(
    ("language", "source"),
    [
        ("c", "int main( { return 0; }\n"),
        ("cpp", "int main() { undefined_fn(); }\n"),
        ("python", "def f(:\n    pass\n"),
    ],
)
def test_compile_error(job_example, language, source):
    r = run(make_job(job_example, language, source))
    assert r["verdict"] == "compile_error"
    assert r["compile_output"]
    assert {t["verdict"] for t in r["test_results"]} == {"skipped"}


def test_time_limit_cpu(job_example):
    r = run(make_job(job_example, "c", "int main(){volatile unsigned long i=0;for(;;)i++;}\n"))
    assert r["verdict"] == "time_limit_exceeded"


def test_time_limit_wall(job_example):
    r = run(make_job(job_example, "c", "#include <unistd.h>\nint main(){sleep(30);}\n"))
    assert r["verdict"] == "time_limit_exceeded"


@pytest.mark.parametrize(
    ("language", "source"),
    [
        (
            "c",
            "#include <stdlib.h>\n#include <string.h>\n"
            "int main(){for(;;){char*p=malloc(16<<20);if(!p)return 3;memset(p,1,16<<20);}}\n",
        ),
        ("python", "a = []\nwhile True:\n    a.append(bytearray(16 << 20))\n"),
    ],
)
def test_memory_limit(job_example, language, source):
    r = run(make_job(job_example, language, source, mem_kb=65536))
    assert r["verdict"] == "memory_limit_exceeded", r["test_results"][0]


@pytest.mark.parametrize(
    ("language", "source"),
    [
        ("c", "int main(){int *p=0; return *p;}\n"),
        ("c", "int main(){return 1;}\n"),
        ("python", "raise SystemExit(5)\n"),
        ("python", "1/0\n"),
    ],
)
def test_runtime_error(job_example, language, source):
    r = run(make_job(job_example, language, source))
    assert r["verdict"] == "runtime_error", r["test_results"][0]


def test_output_limit(job_example):
    src = "import sys\nwhile True:\n    sys.stdout.write('x' * 65536)\n"
    r = run(make_job(job_example, "python", src, out_kb=64))
    assert r["verdict"] == "output_limit_exceeded", r["test_results"][0]


def test_example_job_from_contract(job_example):
    r = run(job_example)
    assert r["verdict"] == "accepted"
