"""Tests for the command-line interface."""

from __future__ import annotations

import io
import json
from contextlib import redirect_stdout

from jsonpath_oracle.cli import main


def _run(args, capture=True):
    buf = io.StringIO()
    with redirect_stdout(buf):
        code = main(args)
    return code, buf.getvalue()


def test_cli_values_from_file(tmp_path):
    p = tmp_path / "doc.json"
    p.write_text(json.dumps({"a": [1, 2, 3]}), encoding="utf-8")
    code, out = _run(["$.a[*]", str(p), "--compact"])
    assert code == 0
    assert json.loads(out) == [1, 2, 3]


def test_cli_paths(tmp_path):
    p = tmp_path / "doc.json"
    p.write_text(json.dumps({"a": {"b": 1}}), encoding="utf-8")
    code, out = _run(["$..b", str(p), "--paths", "--compact"])
    assert code == 0
    assert json.loads(out) == ["$['a']['b']"]


def test_cli_stdin(monkeypatch):
    import sys

    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps({"x": 5})))
    code, out = _run(["$.x", "-", "--compact"])
    assert code == 0
    assert json.loads(out) == [5]


def test_cli_query_error(tmp_path):
    p = tmp_path / "doc.json"
    p.write_text("{}", encoding="utf-8")
    code, _ = _run(["$.[", str(p)])
    assert code == 1


def test_cli_missing_file():
    code, _ = _run(["$.a", "does-not-exist.json"])
    assert code == 2
