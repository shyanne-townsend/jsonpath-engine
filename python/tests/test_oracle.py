"""Unit tests for the independent oracle evaluator."""

from __future__ import annotations

import pytest

from jsonpath_oracle.oracle import (
    OracleError,
    _slice_indices,
    evaluate,
    normalized_path,
    query_values,
)

DOC = {
    "a": {"b": {"c": 42}},
    "arr": [10, 20, 30, 40, 50],
    "people": [
        {"name": "x", "age": 1},
        {"name": "y", "age": 2},
        {"name": "z", "age": 3},
    ],
    "tags": ["p", "q", "r"],
    "flag": True,
    "nothing": None,
}


def test_root_returns_document():
    assert query_values("$", DOC) == [DOC]


def test_deep_child():
    assert query_values("$.a.b.c", DOC) == [42]


def test_bracket_name():
    assert query_values("$['a']['b']['c']", DOC) == [42]


def test_index_and_negative():
    assert query_values("$.arr[0]", DOC) == [10]
    assert query_values("$.arr[-1]", DOC) == [50]
    assert query_values("$.arr[-2]", DOC) == [40]


def test_wildcard_array():
    assert query_values("$.arr[*]", DOC) == [10, 20, 30, 40, 50]


def test_wildcard_object():
    vals = query_values("$.a.b.*", DOC)
    assert vals == [42]


@pytest.mark.parametrize(
    "query,expected",
    [
        ("$.arr[1:3]", [20, 30]),
        ("$.arr[:2]", [10, 20]),
        ("$.arr[3:]", [40, 50]),
        ("$.arr[::2]", [10, 30, 50]),
        ("$.arr[::-1]", [50, 40, 30, 20, 10]),
        ("$.arr[4:1:-1]", [50, 40, 30]),
        ("$.arr[-2:]", [40, 50]),
    ],
)
def test_slices(query, expected):
    assert query_values(query, DOC) == expected


def test_union():
    assert query_values("$.arr[0,2,4]", DOC) == [10, 30, 50]


def test_descendant():
    assert query_values("$..c", DOC) == [42]
    assert sorted(query_values("$..age", DOC)) == [1, 2, 3]


def test_filter_comparison():
    assert query_values("$.people[?(@.age > 1)].name", DOC) == ["y", "z"]


def test_filter_existence():
    assert query_values("$.people[?(@.name)].age", DOC) == [1, 2, 3]


def test_filter_logic():
    q = "$.people[?(@.age >= 2 && @.age <= 2)].name"
    assert query_values(q, DOC) == ["y"]
    q2 = "$.people[?(@.age == 1 || @.age == 3)].name"
    assert query_values(q2, DOC) == ["x", "z"]


def test_filter_not():
    assert query_values("$.people[?(!@.missing)].name", DOC) == ["x", "y", "z"]


def test_filter_length_function():
    assert query_values("$.people[?(length(@.name) == 1)].age", DOC) == [1, 2, 3]
    doc = {"items": [{"tags": ["p", "q", "r"]}, {"tags": ["x"]}]}
    assert query_values("$.items[?(length(@.tags) == 3)].tags", doc) == [
        ["p", "q", "r"]
    ]


def test_filter_count_function():
    doc = {"items": [{"tags": [1, 2, 3]}, {"tags": [1]}]}
    assert query_values("$.items[?(count(@.tags[*]) == 3)].tags", doc) == [[1, 2, 3]]


def test_filter_absolute_root_reference():
    doc = {"limit": 25, "items": [{"v": 10}, {"v": 30}, {"v": 20}]}
    assert query_values("$.items[?(@.v < $.limit)].v", doc) == [10, 20]


def test_bool_not_equal_one():
    doc = {"items": [{"x": True}, {"x": 1}]}
    # True should not equal 1.
    assert query_values("$.items[?(@.x == true)]", doc) == [{"x": True}]
    assert query_values("$.items[?(@.x == 1)]", doc) == [{"x": 1}]


def test_normalized_path():
    nodes = evaluate("$.people[1].name", DOC)
    assert len(nodes) == 1
    assert normalized_path(nodes[0][1]) == "$['people'][1]['name']"


def test_slice_step_zero_empty():
    assert _slice_indices(5, 0, 5, 0) == []


def test_slice_indices_helper():
    assert _slice_indices(5, None, None, None) == [0, 1, 2, 3, 4]
    assert _slice_indices(5, None, None, -1) == [4, 3, 2, 1, 0]
    assert _slice_indices(5, 1, 4, 2) == [1, 3]


def test_parse_error():
    with pytest.raises(OracleError):
        query_values("$.[", DOC)
    with pytest.raises(OracleError):
        query_values("$.foo(", DOC)


def test_missing_key_empty():
    assert query_values("$.nope", DOC) == []


def test_ordering_on_incompatible_types_false():
    doc = {"items": [{"v": "abc"}, {"v": 5}]}
    # comparing string < number yields no match
    assert query_values("$.items[?(@.v < 10)].v", doc) == [5]
