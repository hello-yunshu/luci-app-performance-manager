"""Read-only helpers for slicing source text of the single-file Core.

The shipped Core (package/performance-manager/files/usr/sbin/performance-manager.uc)
keeps callee-before-caller declaration order, so neighbouring-function text slices
are only stable when the target function family is sliced as one contiguous block.
`function_family` exists for source-gate tests whose target may gain adjacent
`<name>_<stage>` helper functions defined immediately above it.
"""

import re


TOP_FUNCTION = re.compile(r"(?m)^function ([A-Za-z_]\w*)\s*\(")


def function_body(name, source):
    """Original neighbouring-function slice: `function name(` to the next `\\nfunction `."""
    start = source.index(f"function {name}(")
    next_function = source.find("\nfunction ", start + 1)
    return source[start:] if next_function < 0 else source[start:next_function]


def function_family(name, source):
    """Slice `function name(` together with adjacent top-level `name_*` helpers.

    Only declarations contiguous with the main function are included, so a
    same-prefix function separated by an unrelated declaration is not absorbed.
    """
    matches = list(TOP_FUNCTION.finditer(source))
    index = next((i for i, match in enumerate(matches) if match.group(1) == name), None)
    if index is None:
        raise KeyError(f"function {name} not found")

    def in_family(member):
        return member == name or member.startswith(name + "_")

    low = high = index
    while low > 0 and in_family(matches[low - 1].group(1)):
        low -= 1
    while high + 1 < len(matches) and in_family(matches[high + 1].group(1)):
        high += 1
    start = matches[low].start()
    end = matches[high + 1].start() if high + 1 < len(matches) else len(source)
    return source[start:end]


def slice_between(source, start_anchor, end_anchor, start_at=0):
    """`source.index(start)`..`source.index(end)` with named errors on missing anchors."""
    try:
        start = source.index(start_anchor, start_at)
    except ValueError as exc:
        raise ValueError(f"slice_between: start anchor not found: {start_anchor!r}") from exc
    try:
        end = source.index(end_anchor, start)
    except ValueError as exc:
        raise ValueError(
            f"slice_between: end anchor {end_anchor!r} not found after {start_anchor!r}"
        ) from exc
    return source[start:end]