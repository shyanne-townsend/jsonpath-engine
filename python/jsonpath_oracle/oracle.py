"""An independent reference JSONPath evaluator (the "oracle").

This is a self-contained, regex/recursive-descent implementation written
separately from the TypeScript engine. Its sole purpose is to validate the
expected results stored in the shared conformance suite: if the oracle and the
hand-written expectations disagree, one of them is wrong, and the harness fails.

It implements the same surface the TypeScript engine targets:

* child access (``.name`` / ``['name']``) and bracket unions
* array indexing (incl. negative) and slices ``[start:end:step]``
* wildcards ``*`` / ``[*]``
* recursive descent ``..``
* filter selectors ``[?(...)]`` with comparisons, ``&&`` / ``||`` / ``!`` and the
  ``length`` / ``count`` / ``value`` functions, plus ``@`` and ``$`` paths.

The grammar and semantics intentionally mirror the TypeScript parser/evaluator
so the two agree case-for-case. The code favors clarity over performance.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Iterator, List, Optional, Tuple, Union

JsonValue = Any


class OracleError(Exception):
    """Raised on a malformed query or evaluation error."""


# ---------------------------------------------------------------------------
# Tokenizer
# ---------------------------------------------------------------------------

_PUNCT = {
    "(": "lparen",
    ")": "rparen",
    "[": "lbracket",
    "]": "rbracket",
    ",": "comma",
    ":": "colon",
    "*": "star",
    "?": "question",
}


@dataclass
class Tok:
    type: str
    value: str
    num: Optional[float] = None
    pos: int = 0


def _tokenize(s: str) -> List[Tok]:
    toks: List[Tok] = []
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c in " \t\r\n":
            i += 1
            continue
        start = i
        if c == "$":
            toks.append(Tok("root", "$", pos=start))
            i += 1
        elif c == "@":
            toks.append(Tok("current", "@", pos=start))
            i += 1
        elif c == ".":
            if i + 1 < n and s[i + 1] == ".":
                toks.append(Tok("dotdot", "..", pos=start))
                i += 2
            else:
                toks.append(Tok("dot", ".", pos=start))
                i += 1
        elif c in _PUNCT:
            toks.append(Tok(_PUNCT[c], c, pos=start))
            i += 1
        elif c == "!":
            if i + 1 < n and s[i + 1] == "=":
                toks.append(Tok("op", "!=", pos=start))
                i += 2
            else:
                toks.append(Tok("bang", "!", pos=start))
                i += 1
        elif c == "=":
            if i + 1 < n and s[i + 1] == "=":
                toks.append(Tok("op", "==", pos=start))
                i += 2
            else:
                raise OracleError(f"unexpected '=' at {start}")
        elif c in "<>":
            if i + 1 < n and s[i + 1] == "=":
                toks.append(Tok("op", c + "=", pos=start))
                i += 2
            else:
                toks.append(Tok("op", c, pos=start))
                i += 1
        elif c == "&":
            if i + 1 < n and s[i + 1] == "&":
                toks.append(Tok("and", "&&", pos=start))
                i += 2
            else:
                raise OracleError(f"unexpected '&' at {start}")
        elif c == "|":
            if i + 1 < n and s[i + 1] == "|":
                toks.append(Tok("or", "||", pos=start))
                i += 2
            else:
                raise OracleError(f"unexpected '|' at {start}")
        elif c in "\"'":
            value, i = _read_string(s, i, c)
            toks.append(Tok("string", value, pos=start))
        elif c == "-" or c.isdigit():
            text, value, i = _read_number(s, i)
            toks.append(Tok("number", text, num=value, pos=start))
        elif c.isalpha() or c == "_":
            j = i + 1
            while j < n and (s[j].isalnum() or s[j] == "_"):
                j += 1
            word = s[i:j]
            if word in ("true", "false", "null"):
                toks.append(Tok(word, word, pos=start))
            else:
                toks.append(Tok("name", word, pos=start))
            i = j
        else:
            raise OracleError(f"unexpected character {c!r} at {start}")
    toks.append(Tok("eof", "", pos=n))
    return toks


def _read_string(s: str, start: int, quote: str) -> Tuple[str, int]:
    i = start + 1
    n = len(s)
    out: List[str] = []
    escapes = {
        "n": "\n",
        "t": "\t",
        "r": "\r",
        "b": "\b",
        "f": "\f",
        "/": "/",
        "\\": "\\",
        "'": "'",
        '"': '"',
    }
    while i < n:
        c = s[i]
        if c == "\\":
            e = s[i + 1] if i + 1 < n else ""
            if e == "u":
                hexs = s[i + 2 : i + 6]
                if len(hexs) != 4:
                    raise OracleError("bad unicode escape")
                out.append(chr(int(hexs, 16)))
                i += 6
                continue
            if e not in escapes:
                raise OracleError(f"bad escape \\{e}")
            out.append(escapes[e])
            i += 2
            continue
        if c == quote:
            return "".join(out), i + 1
        out.append(c)
        i += 1
    raise OracleError("unterminated string")


def _read_number(s: str, start: int) -> Tuple[str, float, int]:
    i = start
    n = len(s)
    if s[i] == "-":
        i += 1
    while i < n and s[i].isdigit():
        i += 1
    if i < n and s[i] == ".":
        i += 1
        while i < n and s[i].isdigit():
            i += 1
    if i < n and s[i] in "eE":
        i += 1
        if i < n and s[i] in "+-":
            i += 1
        while i < n and s[i].isdigit():
            i += 1
    text = s[start:i]
    value = float(text)
    return text, value, i


# ---------------------------------------------------------------------------
# AST nodes (lightweight tuples/dataclasses)
# ---------------------------------------------------------------------------


@dataclass
class NameSel:
    name: str


@dataclass
class IndexSel:
    index: int


@dataclass
class WildcardSel:
    pass


@dataclass
class SliceSel:
    start: Optional[int]
    end: Optional[int]
    step: Optional[int]


@dataclass
class FilterSel:
    expr: "Expr"


Selector = Union[NameSel, IndexSel, WildcardSel, SliceSel, FilterSel]


@dataclass
class Segment:
    descendant: bool
    selectors: List[Selector]


# Filter expressions
@dataclass
class Lit:
    value: JsonValue


@dataclass
class Path:
    root: str  # '$' or '@'
    segments: List[Segment]


@dataclass
class Cmp:
    op: str
    left: "Expr"
    right: "Expr"


@dataclass
class Logic:
    op: str
    left: "Expr"
    right: "Expr"


@dataclass
class Not:
    operand: "Expr"


@dataclass
class Func:
    name: str
    args: List["Expr"]


Expr = Union[Lit, Path, Cmp, Logic, Not, Func]

_FUNCTIONS = {"length", "count", "value"}


# ---------------------------------------------------------------------------
# Parser
# ---------------------------------------------------------------------------


class _Parser:
    def __init__(self, text: str):
        self.toks = _tokenize(text)
        self.i = 0

    def peek(self, k: int = 0) -> Tok:
        return self.toks[min(self.i + k, len(self.toks) - 1)]

    def nxt(self) -> Tok:
        t = self.toks[self.i]
        self.i += 1
        return t

    def expect(self, ty: str) -> Tok:
        t = self.peek()
        if t.type != ty:
            raise OracleError(f"expected {ty}, got {t.value or t.type!r} at {t.pos}")
        return self.nxt()

    def parse_query(self) -> List[Segment]:
        self.expect("root")
        segs = self.parse_segments()
        if self.peek().type != "eof":
            t = self.peek()
            raise OracleError(f"trailing input {t.value or t.type!r} at {t.pos}")
        return segs

    def parse_segments(self) -> List[Segment]:
        segs: List[Segment] = []
        while True:
            t = self.peek()
            if t.type == "dot":
                self.nxt()
                segs.append(self._dot_segment(False))
            elif t.type == "dotdot":
                self.nxt()
                segs.append(self._descendant_segment())
            elif t.type == "lbracket":
                self.nxt()
                sels = self._bracketed()
                self.expect("rbracket")
                segs.append(Segment(False, sels))
            else:
                break
        return segs

    def _dot_segment(self, descendant: bool) -> Segment:
        t = self.peek()
        if t.type == "name":
            self.nxt()
            return Segment(descendant, [NameSel(t.value)])
        if t.type == "star":
            self.nxt()
            return Segment(descendant, [WildcardSel()])
        raise OracleError(f"expected name or * after . at {t.pos}")

    def _descendant_segment(self) -> Segment:
        t = self.peek()
        if t.type == "name":
            self.nxt()
            return Segment(True, [NameSel(t.value)])
        if t.type == "star":
            self.nxt()
            return Segment(True, [WildcardSel()])
        if t.type == "lbracket":
            self.nxt()
            sels = self._bracketed()
            self.expect("rbracket")
            return Segment(True, sels)
        raise OracleError(f"expected name, * or [ after .. at {t.pos}")

    def _bracketed(self) -> List[Selector]:
        sels = [self._selector()]
        while self.peek().type == "comma":
            self.nxt()
            sels.append(self._selector())
        return sels

    def _selector(self) -> Selector:
        t = self.peek()
        if t.type == "star":
            self.nxt()
            return WildcardSel()
        if t.type == "string":
            self.nxt()
            return NameSel(t.value)
        if t.type == "question":
            self.nxt()
            return self._filter()
        if t.type in ("number", "colon"):
            return self._index_or_slice()
        raise OracleError(f"unexpected {t.value or t.type!r} in bracket at {t.pos}")

    def _filter(self) -> FilterSel:
        wrapped = False
        if self.peek().type == "lparen":
            self.nxt()
            wrapped = True
        expr = self._expr()
        if wrapped:
            self.expect("rparen")
        return FilterSel(expr)

    def _index_or_slice(self) -> Selector:
        first = self._maybe_int()
        if self.peek().type != "colon":
            if first is None:
                raise OracleError("expected index")
            return IndexSel(first)
        self.expect("colon")
        end = self._maybe_int()
        step: Optional[int] = None
        if self.peek().type == "colon":
            self.nxt()
            step = self._maybe_int()
        return SliceSel(first, end, step)

    def _maybe_int(self) -> Optional[int]:
        t = self.peek()
        if t.type == "number":
            self.nxt()
            assert t.num is not None
            if t.num != int(t.num):
                raise OracleError("index must be integer")
            return int(t.num)
        return None

    # filter expression grammar
    def _expr(self) -> Expr:
        return self._or()

    def _or(self) -> Expr:
        left = self._and()
        while self.peek().type == "or":
            self.nxt()
            left = Logic("||", left, self._and())
        return left

    def _and(self) -> Expr:
        left = self._not()
        while self.peek().type == "and":
            self.nxt()
            left = Logic("&&", left, self._not())
        return left

    def _not(self) -> Expr:
        if self.peek().type == "bang":
            self.nxt()
            return Not(self._not())
        return self._cmp()

    def _cmp(self) -> Expr:
        left = self._primary()
        if self.peek().type == "op":
            op = self.nxt().value
            right = self._primary()
            return Cmp(op, left, right)
        return left

    def _primary(self) -> Expr:
        t = self.peek()
        if t.type == "lparen":
            self.nxt()
            inner = self._expr()
            self.expect("rparen")
            return inner
        if t.type == "number":
            self.nxt()
            assert t.num is not None
            val: JsonValue = int(t.num) if t.num == int(t.num) else t.num
            return Lit(val)
        if t.type == "string":
            self.nxt()
            return Lit(t.value)
        if t.type == "true":
            self.nxt()
            return Lit(True)
        if t.type == "false":
            self.nxt()
            return Lit(False)
        if t.type == "null":
            self.nxt()
            return Lit(None)
        if t.type == "current":
            self.nxt()
            return Path("@", self.parse_segments())
        if t.type == "root":
            self.nxt()
            return Path("$", self.parse_segments())
        if t.type == "name":
            name = t.value
            if name not in _FUNCTIONS:
                raise OracleError(f"unknown function {name!r}")
            self.nxt()
            self.expect("lparen")
            args: List[Expr] = []
            if self.peek().type != "rparen":
                args.append(self._expr())
                while self.peek().type == "comma":
                    self.nxt()
                    args.append(self._expr())
            self.expect("rparen")
            return Func(name, args)
        raise OracleError(f"unexpected {t.value or t.type!r} in expr at {t.pos}")


# ---------------------------------------------------------------------------
# Evaluator
# ---------------------------------------------------------------------------

# A node is (value, path-components)
Node = Tuple[JsonValue, Tuple[Union[str, int], ...]]

# Sentinel for "nothing" (distinct from JSON null)
NOTHING = object()


def _is_object(v: JsonValue) -> bool:
    return isinstance(v, dict)


def _is_array(v: JsonValue) -> bool:
    return isinstance(v, list)


def _slice_indices(
    length: int, start: Optional[int], end: Optional[int], step: Optional[int]
) -> List[int]:
    s = 1 if step is None else step
    if s == 0:
        return []
    # Python slice semantics replicate the engine's required behavior.
    py = slice(start, end, s)
    return list(range(*py.indices(length)))


def _apply_selector(sel: Selector, node: Node, root: JsonValue) -> List[Node]:
    value, path = node
    out: List[Node] = []
    if isinstance(sel, NameSel):
        if _is_object(value) and sel.name in value:
            out.append((value[sel.name], path + (sel.name,)))
    elif isinstance(sel, IndexSel):
        if _is_array(value):
            idx = sel.index
            if idx < 0:
                idx += len(value)
            if 0 <= idx < len(value):
                out.append((value[idx], path + (idx,)))
    elif isinstance(sel, WildcardSel):
        if _is_array(value):
            for i, v in enumerate(value):
                out.append((v, path + (i,)))
        elif _is_object(value):
            for k, v in value.items():
                out.append((v, path + (k,)))
    elif isinstance(sel, SliceSel):
        if _is_array(value):
            for i in _slice_indices(len(value), sel.start, sel.end, sel.step):
                out.append((value[i], path + (i,)))
    elif isinstance(sel, FilterSel):
        children: List[Node] = []
        if _is_array(value):
            for i, v in enumerate(value):
                children.append((v, path + (i,)))
        elif _is_object(value):
            for k, v in value.items():
                children.append((v, path + (k,)))
        for child in children:
            if _eval_filter(sel.expr, child, root):
                out.append(child)
    return out


def _descendants(node: Node) -> Iterator[Node]:
    yield node
    value, path = node
    if _is_array(value):
        for i, v in enumerate(value):
            yield from _descendants((v, path + (i,)))
    elif _is_object(value):
        for k, v in value.items():
            yield from _descendants((v, path + (k,)))


def _apply_segment(seg: Segment, nodes: List[Node], root: JsonValue) -> List[Node]:
    if seg.descendant:
        base: List[Node] = []
        for node in nodes:
            base.extend(_descendants(node))
    else:
        base = nodes
    out: List[Node] = []
    for node in base:
        for sel in seg.selectors:
            out.extend(_apply_selector(sel, node, root))
    return out


def _apply_segments(
    segments: List[Segment], nodes: List[Node], root: JsonValue
) -> List[Node]:
    cur = nodes
    for seg in segments:
        cur = _apply_segment(seg, cur, root)
    return cur


def _eval_path(expr: Path, current: Node, root: JsonValue) -> List[Node]:
    if expr.root == "$":
        start: Node = (root, ())
    else:
        start = current
    return _apply_segments(expr.segments, [start], root)


def _eval_operand(expr: Expr, current: Node, root: JsonValue) -> JsonValue:
    if isinstance(expr, Lit):
        return expr.value
    if isinstance(expr, Path):
        nodes = _eval_path(expr, current, root)
        if len(nodes) == 1:
            return nodes[0][0]
        return NOTHING
    if isinstance(expr, Func):
        return _eval_function(expr, current, root)
    # Comparisons / logical produce booleans when used as operands.
    return _eval_filter(expr, current, root)


def _eval_function(expr: Func, current: Node, root: JsonValue) -> JsonValue:
    if expr.name == "length":
        v = _eval_operand(expr.args[0], current, root)
        if v is NOTHING:
            return NOTHING
        if isinstance(v, str) or isinstance(v, list):
            return len(v)
        if isinstance(v, dict):
            return len(v)
        return NOTHING
    if expr.name == "count":
        arg = expr.args[0]
        if isinstance(arg, Path):
            return len(_eval_path(arg, current, root))
        v = _eval_operand(arg, current, root)
        return 0 if v is NOTHING else 1
    if expr.name == "value":
        arg = expr.args[0]
        if isinstance(arg, Path):
            nodes = _eval_path(arg, current, root)
            return nodes[0][0] if len(nodes) == 1 else NOTHING
        return _eval_operand(arg, current, root)
    raise OracleError(f"unknown function {expr.name!r}")


_CMP: dict[str, Callable[[Any, Any], bool]] = {}


def _compare(op: str, left: JsonValue, right: JsonValue) -> bool:
    left_nothing = left is NOTHING
    right_nothing = right is NOTHING
    if left_nothing or right_nothing:
        # Only == / != are defined when an operand is missing.
        if op == "==":
            return left_nothing and right_nothing
        if op == "!=":
            return not (left_nothing and right_nothing)
        return False
    if op == "==":
        return _equal(left, right)
    if op == "!=":
        return not _equal(left, right)
    # Ordering comparisons require comparable scalars of compatible type.
    if isinstance(left, bool) or isinstance(right, bool):
        return False
    num = (int, float)
    if isinstance(left, num) and isinstance(right, num):
        a, b = left, right
    elif isinstance(left, str) and isinstance(right, str):
        a, b = left, right
    else:
        return False
    if op == "<":
        return a < b
    if op == "<=":
        return a <= b
    if op == ">":
        return a > b
    if op == ">=":
        return a >= b
    raise OracleError(f"unknown operator {op!r}")


def _equal(a: JsonValue, b: JsonValue) -> bool:
    # Distinguish booleans from numbers (True != 1 in JSONPath semantics).
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    # null, strings, arrays, objects: structural equality of the same kind.
    return type(a) is type(b) and a == b


def _truthy_existence(expr: Expr, current: Node, root: JsonValue) -> bool:
    """Evaluate an expression in boolean/existence context."""
    if isinstance(expr, Path):
        return len(_eval_path(expr, current, root)) > 0
    if isinstance(expr, Func):
        v = _eval_function(expr, current, root)
        if v is NOTHING:
            return False
        return bool(v)
    if isinstance(expr, Lit):
        return bool(expr.value)
    return _eval_filter(expr, current, root)


def _eval_filter(expr: Expr, current: Node, root: JsonValue) -> bool:
    if isinstance(expr, Logic):
        if expr.op == "&&":
            return _eval_filter(expr.left, current, root) and _eval_filter(
                expr.right, current, root
            )
        return _eval_filter(expr.left, current, root) or _eval_filter(
            expr.right, current, root
        )
    if isinstance(expr, Not):
        return not _eval_filter(expr.operand, current, root)
    if isinstance(expr, Cmp):
        left = _eval_operand(expr.left, current, root)
        right = _eval_operand(expr.right, current, root)
        return _compare(expr.op, left, right)
    return _truthy_existence(expr, current, root)


def evaluate(query_str: str, document: JsonValue) -> List[Node]:
    """Evaluate a query against a document, returning (value, path) nodes."""
    segments = _Parser(query_str).parse_query()
    return _apply_segments(segments, [(document, ())], document)


def query_values(query_str: str, document: JsonValue) -> List[JsonValue]:
    """Evaluate a query, returning just the matched values in document order."""
    return [v for v, _ in evaluate(query_str, document)]


def normalized_path(path: Tuple[Union[str, int], ...]) -> str:
    """Render a path-component tuple as a normalized JSONPath string."""
    out = "$"
    for c in path:
        if isinstance(c, int):
            out += f"[{c}]"
        else:
            esc = c.replace("\\", "\\\\").replace("'", "\\'")
            out += f"['{esc}']"
    return out
