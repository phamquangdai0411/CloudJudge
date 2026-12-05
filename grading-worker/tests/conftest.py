import copy
import json
from pathlib import Path

import pytest

CONTRACTS_DIR = Path(__file__).resolve().parents[2] / "contracts"


@pytest.fixture
def contracts_dir() -> Path:
    return CONTRACTS_DIR


@pytest.fixture
def job_example() -> dict:
    return copy.deepcopy(
        json.loads((CONTRACTS_DIR / "examples" / "grading-job.example.json").read_text())
    )


@pytest.fixture
def result_example() -> dict:
    return copy.deepcopy(
        json.loads((CONTRACTS_DIR / "examples" / "grading-result.example.json").read_text())
    )
