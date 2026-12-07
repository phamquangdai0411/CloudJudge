import pytest

from cloudjudge_worker.checker import check


@pytest.mark.parametrize(
    ("expected", "actual", "ok"),
    [
        ("3\n", "3\n", True),
        ("3\n", "3", True),  # thiếu newline cuối
        ("3\n", "3   \n\n\n", True),  # khoảng trắng cuối dòng, dòng trống cuối
        ("1 2\n3\n", "1 2\r\n3\r\n", True),  # CRLF
        ("1 2\n", "1  2\n", False),  # exact phân biệt khoảng trắng giữa dòng
        ("1\n2\n", "1 2\n", False),
        ("3\n", "4\n", False),
        ("", "", True),
        ("", "\n", True),
    ],
)
def test_exact(expected, actual, ok):
    assert check("exact", expected, actual) is ok


@pytest.mark.parametrize(
    ("expected", "actual", "ok"),
    [
        ("1 2\n3\n", "1\n2 3", True),
        ("1 2", "1  2\t\n", True),
        ("1 2", "1 2 3", False),
        ("abc", "ABC", False),
    ],
)
def test_token(expected, actual, ok):
    assert check("token", expected, actual) is ok


@pytest.mark.parametrize(
    ("expected", "actual", "tol", "ok"),
    [
        ("3.14159", "3.1416", 1e-4, True),  # sai số tuyệt đối
        ("3.14159", "3.15", 1e-4, False),
        ("1000000", "1000000.5", 1e-6, True),  # sai số tương đối
        ("0.5 YES", "0.5000001 YES", 1e-6, True),  # token không phải số so chính xác
        ("0.5 YES", "0.5 yes", 1e-6, False),
        ("1 2", "1", 1e-6, False),
        ("nan", "nan", 1e-6, True),  # NaN không phải số -> so như chuỗi
        ("nan", "0", 1e-6, False),
        ("inf", "inf", 1e-6, True),
        ("1e3", "1000", 0.0, True),
    ],
)
def test_float(expected, actual, tol, ok):
    assert check("float", expected, actual, tol) is ok


def test_float_requires_tolerance():
    with pytest.raises(ValueError):
        check("float", "1", "1")


def test_unknown_checker():
    with pytest.raises(ValueError):
        check("regex", "1", "1")
