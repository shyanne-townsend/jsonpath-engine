"""Reference JSONPath oracle and conformance harness.

This package provides:

* :mod:`jsonpath_oracle.oracle` — an independent, deliberately simple JSONPath
  evaluator used to validate the expected results stored in the shared
  conformance suite. It is *not* the implementation under test; it exists so the
  suite's expectations can be checked from a second, independent codebase.
* :mod:`jsonpath_oracle.suite` — a loader for the shared conformance-suite JSON
  format consumed by both the Python harness and the TypeScript engine.
* :mod:`jsonpath_oracle.cli` — a small command-line tool to run a query against
  a JSON file.
"""

from .oracle import OracleError, evaluate, query_values
from .suite import Case, ConformanceSuite, load_suite

__all__ = [
    "OracleError",
    "evaluate",
    "query_values",
    "Case",
    "ConformanceSuite",
    "load_suite",
]
