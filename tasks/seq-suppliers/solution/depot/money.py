"""Amounts are integers in cents."""
import re

from .errors import InvalidInput

_AMOUNT = re.compile(r"^(-?)(\d+)(?:\.(\d{1,2}))?$")


def parse_amount(text):
    """'12.5' -> 1250"""
    match = _AMOUNT.match(text.strip())
    if not match:
        raise InvalidInput(f"not an amount: {text!r}")
    sign, whole, cents = match.groups()
    value = int(whole) * 100 + int((cents or "0").ljust(2, "0"))
    return -value if sign else value


def format_amount(cents):
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    return f"{sign}{cents // 100:,}.{cents % 100:02d}"


CURRENCY = "EUR"


def format_machine_amount(cents):
    """'1234.50 EUR' for texts that suppliers' software reads: no thousands separators, the currency behind."""
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    return f"{sign}{cents // 100}.{cents % 100:02d} {CURRENCY}"


def div_half_up(numerator, denominator):
    """Integer division rounded half up, away from zero for negative values."""
    if numerator < 0:
        return -div_half_up(-numerator, denominator)
    return (2 * numerator + denominator) // (2 * denominator)


def percent_of(amount, percent):
    return div_half_up(amount * percent, 100)


def split(total, weights):
    """Split `total` in proportion to `weights` so that the parts add up exactly (largest remainder)."""
    whole = sum(weights)
    if whole == 0:
        return [0] * len(weights)
    parts = [total * w // whole for w in weights]
    rest = total - sum(parts)
    by_remainder = sorted(range(len(weights)), key=lambda i: (-(total * weights[i] % whole), i))
    for i in by_remainder[:rest]:
        parts[i] += 1
    return parts
