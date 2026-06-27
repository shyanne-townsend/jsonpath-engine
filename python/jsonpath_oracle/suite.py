"""Loader for the shared JSON conformance-suite format.

The suite lives at ``fixtures/conformance.json`` and is consumed by both the
Python harness (this package) and the TypeScript engine. Each case names an
input document (resolved against the ``documents`` map), a query, and the
expected list of matched values.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

# Repo root is two levels up from this file: python/jsonpath_oracle/ -> repo
_REPO_ROOT = Path(__file__).resolve().parents[2]
_FIXTURES = _REPO_ROOT / "fixtures"


@dataclass
class Case:
    name: str
    query: str
    document_key: str
    expected: List[Any]
    unordered: bool = False


@dataclass
class ConformanceSuite:
    description: str
    documents: Dict[str, Any]
    cases: List[Case]

    def document_for(self, case: Case) -> Any:
        return self.documents[case.document_key]


def _load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_suite(suite_path: Optional[Path] = None) -> ConformanceSuite:
    """Load the conformance suite and all referenced input documents."""
    path = suite_path or (_FIXTURES / "conformance.json")
    raw = _load_json(path)

    doc_files: Dict[str, str] = raw["documents"]
    documents: Dict[str, Any] = {}
    for key, filename in doc_files.items():
        documents[key] = _load_json(_FIXTURES / filename)

    cases: List[Case] = []
    for c in raw["cases"]:
        cases.append(
            Case(
                name=c["name"],
                query=c["query"],
                document_key=c["document"],
                expected=c["expected"],
                unordered=bool(c.get("unordered", False)),
            )
        )

    return ConformanceSuite(
        description=raw.get("description", ""),
        documents=documents,
        cases=cases,
    )
