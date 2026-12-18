#!/usr/bin/env python3
"""Reject ucode calls to function declarations initialized later.

The target ucode does not hoist function declarations.  A function body keeps
the free-variable binding state from when its declaration executes, so even a
call after the later function has been defined can fail.  `ucode -c` only checks
syntax and cannot see this.  This lightweight lexical audit covers the shipped
Core's top-level named functions and explicit forward `let` hooks.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def display_path(path: Path) -> str:
    """Report a repository-relative path so host-syntax output is portable."""
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return str(path)


@dataclass(frozen=True)
class Function:
    name: str
    start: int
    body_start: int
    body_end: int
    params: str


def mask_comments_and_quotes(source: str) -> str:
    """Blank comments and quoted strings while preserving offsets/newlines.

    Template literals are blanked because literal JSON often contains braces;
    calls inside ${...} are covered by real ucode smoke/harness execution.
    """
    out = list(source)
    i, n = 0, len(source)
    while i < n:
        c = source[i]
        if c == "`":
            # For structural analysis, blank the complete template.  Calls in
            # ${...} are checked separately by the runtime smoke/harness paths;
            # leaving literal JSON braces here would corrupt body matching.
            j = i + 1
            while j < n:
                if source[j] == "\\":
                    j += 2
                    continue
                if source[j] == "`":
                    break
                j += 1
            for k in range(i + 1, min(j + 1, n)):
                if out[k] != "\n":
                    out[k] = " "
            i = j + 1
            continue
        if c == "/" and i + 1 < n and source[i + 1] not in "/*":
            previous = source[:i].rstrip()
            previous_char = previous[-1] if previous else ""
            if previous_char in "([{=,:;!&|?":
                j = i + 1
                in_class = False
                while j < n:
                    if source[j] == "\\":
                        j += 2
                        continue
                    if source[j] == "[":
                        in_class = True
                    elif source[j] == "]":
                        in_class = False
                    elif source[j] == "/" and not in_class:
                        j += 1
                        break
                    elif source[j] == "\n":
                        break
                    j += 1
                for k in range(i, min(j, n)):
                    if out[k] != "\n":
                        out[k] = " "
                i = j
                continue
        if c in "'\"":
            quote = c
            j = i + 1
            while j < n:
                if source[j] == "\\":
                    j += 2
                    continue
                if source[j] == quote:
                    j += 1
                    break
                j += 1
            for k in range(i + 1, min(j, n)):
                if out[k] != "\n":
                    out[k] = " "
            i = j
            continue
        if c == "/" and i + 1 < n and source[i + 1] == "/":
            j = source.find("\n", i + 2)
            if j < 0:
                j = n
            for k in range(i, j):
                out[k] = " "
            i = j
            continue
        if c == "/" and i + 1 < n and source[i + 1] == "*":
            j = source.find("*/", i + 2)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                if out[k] != "\n":
                    out[k] = " "
            i = j
            continue
        i += 1
    return "".join(out)


def _matching_brace(masked: str, start: int) -> int:
    depth = 0
    for i in range(start, len(masked)):
        if masked[i] == "{":
            depth += 1
        elif masked[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ValueError("unbalanced function body")


def top_level_functions(masked: str) -> list[Function]:
    functions = []
    for match in re.finditer(r"(?m)^function\s+([A-Za-z_]\w*)\s*\(", masked):
        paren = masked.index("(", match.start())
        depth = 0
        close = None
        for i in range(paren, len(masked)):
            if masked[i] == "(":
                depth += 1
            elif masked[i] == ")":
                depth -= 1
                if depth == 0:
                    close = i
                    break
        if close is None:
            raise ValueError(f"unbalanced parameters for {match.group(1)}")
        body_start = masked.index("{", close)
        functions.append(Function(match.group(1), match.start(), body_start,
                                   _matching_brace(masked, body_start), masked[paren + 1:close]))
    return functions


def _line(source: str, offset: int) -> int:
    return source.count("\n", 0, offset) + 1


def declared_binding_names(statement_prefix: str) -> set[str]:
    """Names introduced by top-level let/const declarations before a caller."""
    names: set[str] = set()
    for match in re.finditer(r"(?m)^(?:let|const)\s+([^;\n]+);", statement_prefix):
        declaration = match.group(1)
        # Only the left side of each declarator's '=' introduces a binding.
        # Never scan the initializer: `let x = later_fn()` is not `later_fn`.
        for segment in declaration.split(","):
            lhs = segment.split("=", 1)[0]
            names.update(re.findall(r"[A-Za-z_]\w*", lhs))
    return names


def find_forward_function_calls(source: str) -> list[dict]:
    masked = mask_comments_and_quotes(source)
    functions = top_level_functions(masked)
    by_name: dict[str, Function] = {}
    for function in functions:
        # The Core has one top-level declaration per name.  Duplicate declarations
        # are a separate syntax/maintenance error; retain the first for ordering.
        by_name.setdefault(function.name, function)

    violations = []
    for caller in functions:
        body = masked[caller.body_start + 1:caller.body_end]
        prior_bindings = declared_binding_names(masked[:caller.start])
        for name, callee in by_name.items():
            if callee.start <= caller.start or name == caller.name:
                continue
            # A top-level forward binding declared before the caller is valid;
            # its assignment may happen later before the first actual call.
            if name in prior_bindings:
                continue
            params = set(re.findall(r"[A-Za-z_]\w*", caller.params))
            if name in params:
                continue
            local_shadow = False
            for declaration in re.finditer(r"\b(?:let|const|var)\s+([^;{}]+);", body):
                for segment in declaration.group(1).split(","):
                    lhs = segment.split("=", 1)[0]
                    if re.search(r"\b" + re.escape(name) + r"\b", lhs):
                        local_shadow = True
                        break
                if local_shadow:
                    break
            if local_shadow:
                continue
            call = re.search(
                r"(?<![A-Za-z0-9_$.])" + re.escape(name) + r"\s*\(",
                body,
            )
            if not call:
                continue
            call_offset = caller.body_start + 1 + call.start()
            violations.append({
                "caller": caller.name,
                "callerLine": _line(source, caller.start),
                "callee": name,
                "calleeLine": _line(source, callee.start),
                "callLine": _line(source, call_offset),
            })
    return sorted(violations, key=lambda row: (row["callLine"], row["callee"]))


def main() -> int:
    import argparse
    import json
    parser = argparse.ArgumentParser()
    parser.add_argument("core", nargs="?", type=Path,
                        default=Path(__file__).resolve().parents[1] /
                        "package/performance-manager/files/usr/sbin/performance-manager.uc")
    args = parser.parse_args()
    source = args.core.read_text()
    violations = find_forward_function_calls(source)
    print(json.dumps({"core": display_path(args.core), "violations": violations,
                      "verdict": "PASS" if not violations else "FAIL"}, indent=2))
    return 1 if violations else 0


if __name__ == "__main__":
    raise SystemExit(main())
