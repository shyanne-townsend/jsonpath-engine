"""Validate the shared conformance suite against the independent oracle.

These tests run on ``main`` (they do not touch the stubbed TypeScript engine).
They prove that every expected-result in ``fixtures/conformance.json`` is what
the independent Python oracle produces — i.e. the expectations are correct. The
TypeScript engine is then held to the same expectations by its own test suite.
"""

from __future__ import annotations

from typing import Any, List

import pytest

from jsonpath_oracle import load_suite, query_values
from jsonpath_oracle.suite import Case

_SUITE = load_suite()


def _as_multiset(values: List[Any]) -> List[str]:
    return sorted(repr(v) for v in values)


@pytest.mark.parametrize("case", _SUITE.cases, ids=[c.name for c in _SUITE.cases])
def test_oracle_matches_expected(case: Case) -> None:
    document = _SUITE.document_for(case)
    actual = query_values(case.query, document)
    if case.unordered:
        assert _as_multiset(actual) == _as_multiset(case.expected)
    else:
        assert actual == case.expected


def test_suite_is_nonempty() -> None:
    assert len(_SUITE.cases) >= 40


def test_every_case_has_known_document() -> None:
    for case in _SUITE.cases:
        assert case.document_key in _SUITE.documents
