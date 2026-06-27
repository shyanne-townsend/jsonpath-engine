"""Command-line interface: run a JSONPath query against a JSON file.

Usage::

    python -m jsonpath_oracle.cli '$.store.book[?(@.price < 10)].title' data.json
    python -m jsonpath_oracle.cli --paths '$..author' data.json
    echo '{"a":[1,2,3]}' | python -m jsonpath_oracle.cli '$.a[*]' -

The output is a JSON array of matched values (or normalized paths with
``--paths``), pretty-printed unless ``--compact`` is given.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import List

from .oracle import OracleError, evaluate, normalized_path


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="jsonpath_oracle.cli",
        description="Run a JSONPath query against a JSON document.",
    )
    parser.add_argument("query", help="the JSONPath query to evaluate")
    parser.add_argument(
        "file",
        help="path to a JSON file, or '-' to read the document from stdin",
    )
    parser.add_argument(
        "--paths",
        action="store_true",
        help="output normalized match paths instead of values",
    )
    parser.add_argument(
        "--compact",
        action="store_true",
        help="emit compact (single-line) JSON output",
    )
    args = parser.parse_args(argv)

    try:
        if args.file == "-":
            document = json.load(sys.stdin)
        else:
            with open(args.file, "r", encoding="utf-8") as fh:
                document = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"error reading input: {exc}", file=sys.stderr)
        return 2

    try:
        nodes = evaluate(args.query, document)
    except OracleError as exc:
        print(f"query error: {exc}", file=sys.stderr)
        return 1

    if args.paths:
        result: object = [normalized_path(path) for _, path in nodes]
    else:
        result = [value for value, _ in nodes]

    indent = None if args.compact else 2
    print(json.dumps(result, indent=indent, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
