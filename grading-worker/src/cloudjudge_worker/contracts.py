"""Kiểm tra thông điệp theo JSON Schema trong thư mục contracts/ của repo."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

JOB_SCHEMA = "grading-job.schema.json"
RESULT_SCHEMA = "grading-result.schema.json"


class ContractViolation(ValueError):
    """Thông điệp không tuân thủ hợp đồng dữ liệu."""

    def __init__(self, schema: str, errors: list[str]) -> None:
        self.schema = schema
        self.errors = errors
        super().__init__(f"{schema}: " + "; ".join(errors))


@cache
def _validator(contracts_dir: Path, schema_name: str) -> Draft202012Validator:
    schema = json.loads((contracts_dir / schema_name).read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def validate(contracts_dir: Path, schema_name: str, message: Any) -> None:
    """Ném ContractViolation nếu message không hợp lệ (liệt kê mọi lỗi, sắp theo vị trí)."""
    validator = _validator(contracts_dir.resolve(), schema_name)
    errors = sorted(validator.iter_errors(message), key=lambda e: list(e.absolute_path))
    if errors:
        raise ContractViolation(
            schema_name,
            [f"{'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message}" for e in errors],
        )


def validate_job(contracts_dir: Path, message: Any) -> None:
    validate(contracts_dir, JOB_SCHEMA, message)


def validate_result(contracts_dir: Path, message: Any) -> None:
    validate(contracts_dir, RESULT_SCHEMA, message)
