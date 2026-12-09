"""Kiểm tra công cụ tổng hợp khảo sát bằng dữ liệu tổng hợp trong chính test (không phải kết quả khảo sát thật)."""

import csv
import io
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import analyze_survey as survey  # noqa: E402

HEADER = survey.SUS_COLUMNS + survey.STUDENT_LIKERT + ["open_like", "open_dislike", "open_want"]


def write_csv(rows: list[list[str]], header: list[str] = HEADER) -> Path:
    handle = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="", encoding="utf-8")
    with handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)
    return Path(handle.name)


def row(sus: list[int], likert: list[int] | None = None, open_like: str = "") -> list[str]:
    likert = likert if likert is not None else [3, 3, 3, 3]
    return [str(v) for v in sus] + [str(v) for v in likert] + [open_like, "", ""]


class SusScore(unittest.TestCase):
    def test_all_neutral_is_fifty(self):
        self.assertEqual(survey.sus_score([3] * 10), 50.0)

    def test_best_possible_is_hundred(self):
        self.assertEqual(survey.sus_score([5, 1] * 5), 100.0)

    def test_worst_possible_is_zero(self):
        self.assertEqual(survey.sus_score([1, 5] * 5), 0.0)

    def test_odd_and_even_items_score_in_opposite_directions(self):
        # q1=4 (odd, +3), q2=2 (even, +3), phần còn lại trung lập (mỗi câu +2): (3+3+8*2)*2,5 = 55
        self.assertEqual(survey.sus_score([4, 2, 3, 3, 3, 3, 3, 3, 3, 3]), 55.0)

    def test_requires_exactly_ten_answers(self):
        with self.assertRaises(survey.SurveyDataError):
            survey.sus_score([3] * 9)


class Report(unittest.TestCase):
    def run_cli(self, path: Path, *extra: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = survey.main([str(path), *extra])
        return code, out.getvalue(), err.getvalue()

    def test_reports_counts_median_and_open_answers_verbatim(self):
        path = write_csv(
            [
                row([5, 1] * 5, [5, 4, 2, 1], "Dễ dùng,  kết quả rõ"),
                row([3] * 10, [4, 4, 3, 2]),
                row([1, 5] * 5, [1, 4, 5, 5]),
                row([4, 2, 3, 3, 3, 3, 3, 3, 3, 3], [4, 4, 4, 3]),
            ]
        )
        code, out, _ = self.run_cli(path)
        self.assertEqual(code, 0)
        self.assertIn("Số phiếu: 4; dùng được: 4; loại vì bỏ trống câu SUS: 0", out)
        self.assertIn("Trung vị: 52,5; min–max: 0,0–100,0", out)  # điểm 100, 50, 0, 55
        self.assertIn("| q11 | 1 | 0 | 0 | 2 | 1 | 0 | 4,0 |", out)
        self.assertIn("- Dễ dùng,  kết quả rõ", out)

    def test_blank_sus_answer_excludes_that_form_and_says_so(self):
        incomplete = row([3] * 10)
        incomplete[2] = ""
        path = write_csv([row([3] * 10), incomplete])
        _, out, _ = self.run_cli(path)
        self.assertIn("Số phiếu: 2; dùng được: 1; loại vì bỏ trống câu SUS: 1", out)

    def test_blank_likert_cell_is_counted_not_guessed(self):
        data = row([3] * 10)
        data[10] = ""
        _, out, _ = self.run_cli(write_csv([data]))
        self.assertIn("| q11 | 0 | 0 | 0 | 0 | 0 | 1 | — |", out)

    def test_out_of_range_value_is_an_error(self):
        data = row([3] * 10)
        data[4] = "6"
        code, _, err = self.run_cli(write_csv([data]))
        self.assertEqual(code, 1)
        self.assertIn("dòng 2, cột q5", err)

    def test_non_numeric_value_is_an_error(self):
        data = row([3] * 10)
        data[0] = "ba"
        code, _, err = self.run_cli(write_csv([data]))
        self.assertEqual(code, 1)
        self.assertIn("không phải số nguyên", err)

    def test_missing_column_is_an_error(self):
        code, _, err = self.run_cli(write_csv([["3", "3"]], header=["q1", "q2"]))
        self.assertEqual(code, 1)
        self.assertIn("thiếu cột", err)

    def test_quartiles_are_skipped_below_four_forms(self):
        _, out, _ = self.run_cli(write_csv([row([3] * 10)] * 3))
        self.assertIn("không tính (dưới 4 phiếu)", out)

    def test_no_complete_form_gives_no_score(self):
        data = row([3] * 10)
        data[0] = ""
        _, out, _ = self.run_cli(write_csv([data]))
        self.assertIn("không tính điểm", out)

    def test_lecturer_mode(self):
        path = write_csv([["5", "4", "3", "Thêm xuất CSV"], ["4", "4", "", ""]], header=["l1", "l2", "l3", "open_improve"])
        code, out, _ = self.run_cli(path, "--lecturer")
        self.assertEqual(code, 0)
        self.assertIn("Số phiếu giảng viên: 2", out)
        self.assertIn("| l3 | 0 | 0 | 1 | 0 | 0 | 1 | 3,0 |", out)
        self.assertIn("- Thêm xuất CSV", out)

    def test_template_headers_match_the_analyzer(self):
        for name, columns in (
            ("responses-template.csv", survey.SUS_COLUMNS + survey.STUDENT_LIKERT),
            ("lecturer-responses-template.csv", survey.LECTURER_LIKERT),
        ):
            header = (ROOT / "survey" / name).read_text(encoding="utf-8").splitlines()[0].split(",")
            for column in columns:
                self.assertIn(column, header, name)


if __name__ == "__main__":
    unittest.main()
