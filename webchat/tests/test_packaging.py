from __future__ import annotations

import shutil
import zipfile
from pathlib import Path

import pytest
from setuptools import build_meta


def test_wheel_contains_rag_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    project = Path(__file__).resolve().parents[1]
    source = tmp_path / "source"
    source.mkdir()
    shutil.copy2(project / "pyproject.toml", source / "pyproject.toml")
    shutil.copytree(
        project / "src",
        source / "src",
        ignore=shutil.ignore_patterns("*.egg-info", "__pycache__"),
    )
    wheels = tmp_path / "wheels"
    wheels.mkdir()
    monkeypatch.chdir(source)

    wheel_name = build_meta.build_wheel(str(wheels))

    with zipfile.ZipFile(wheels / wheel_name) as wheel:
        contents = set(wheel.namelist())
    assert "northstar_webchat/data/faq.jsonl" in contents
    assert "northstar_webchat/data/faq_vectors.pkl" in contents
