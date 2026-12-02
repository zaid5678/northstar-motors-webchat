"""A code safety screen that backs up the model's `safety_concern` flag (D-044, scenario G).

A customer describing a fault that may be unsafe gets safety advice and an inspection, never a sale.
The screen is deliberately broad: a false alarm only costs one missed offer.
"""

from __future__ import annotations

import re

_SYMPTOMS = re.compile(
    r"\b("
    r"grind(s|ing)?|squeal(s|ing)?|screech(es|ing)?|"
    r"warning light|engine light|dashboard light|"
    r"smok(e|es|ing|y)|burning|on fire|"
    r"(brakes?|steering)\s+(\w+\s+)?(fail(ed|ing|s)?|gone|not working|spongy|soft)|"
    r"fail(ed|ing)?\s+brakes?|"
    r"pull(s|ing)?\s+to\s+(one|the)\s+side|"
    r"leak(s|ing)?\s+(fuel|petrol|diesel|brake fluid)|(fuel|petrol|diesel) leak|"
    r"overheat(s|ed|ing)?|"
    r"blow ?out|puncture"
    r")\b",
    re.IGNORECASE,
)


def safety_concern(text: str) -> bool:
    return _SYMPTOMS.search(text) is not None
