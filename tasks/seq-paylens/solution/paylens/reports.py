"""Reports over loaded payments."""

import math
from datetime import timedelta, timezone
from fractions import Fraction

from .bank import is_test_card

__all__ = ["MOSCOW", "by_hour", "daily", "format_amount", "format_percent",
           "percentiles", "problems", "summary"]

# Finance works in Moscow time: UTC+3, no summer time.
MOSCOW = timezone(timedelta(hours=3), "MSK")


def format_percent(part: int, whole: int) -> str:
    """``part`` of ``whole`` as text like ``97,3 %``.

    One decimal, comma as separator, a space before the sign, rounded half
    up. Integer arithmetic only, so there are no float rounding surprises.
    With ``whole`` equal to 0 the result is ``-``.
    """
    if whole == 0:
        return "-"
    # floor(part / whole * 1000 + 1/2), in tenths of a percent
    tenths = (2000 * part + whole) // (2 * whole)
    return f"{tenths // 10},{tenths % 10} %"


def nearest_rank(sorted_values, point):
    """Nearest-rank percentile: the smallest value such that at least
    ``point`` percent of the values are not above it. ``None`` if empty."""
    if not 0 <= point <= 100:
        raise ValueError(f"percentile point out of range: {point!r}")
    if not sorted_values:
        return None
    # Exact arithmetic: no float surprises at exact boundaries.
    rank = math.ceil(Fraction(str(point)) * len(sorted_values) / 100)
    return sorted_values[max(rank, 1) - 1]


def percentiles(payments, points=(50, 95, 99)) -> dict:
    """Attempt durations in ms at the given points, nearest-rank method.

    Over all attempts that have a duration (attempts without a result are
    left out). Every point maps to ``None`` when there are no durations.
    """
    durations = sorted(
        a.ms for p in payments for a in p.attempts if a.ms is not None
    )
    return {point: nearest_rank(durations, point) for point in points}


def by_hour(payments) -> list:
    """Payments per Moscow-time hour, for finance.

    Returns ``(hour, payments, ok, share)`` tuples, only for hours with
    payments, in order of time. A payment belongs to the hour in which its
    first attempt started. ``hour`` is text like ``2026-11-12 09:00``,
    ``ok`` counts the payments that went through in the end, ``share`` is
    ``ok`` of ``payments`` as text from ``format_percent``.
    """
    counts = {}  # naive Moscow hour -> [payments, ok]
    for p in payments:
        local = p.start.astimezone(MOSCOW)
        hour = local.replace(minute=0, second=0, microsecond=0, tzinfo=None)
        entry = counts.setdefault(hour, [0, 0])
        entry[0] += 1
        entry[1] += p.ok
    return [
        (hour.strftime("%Y-%m-%d %H:%M"), total, ok, format_percent(ok, total))
        for hour, (total, ok) in sorted(counts.items())
    ]


def problems(payments, bank) -> list:
    """Technical problems of the bank exchange: ``(what, attempts, payments)``.

    ``bank`` is the result of ``load_bank``. Only failed attempts count, and
    only those that have an exchange in the bank log (others are left out).
    Not problems: a declined card (code 51), the harmless test card
    (``is_test_card``) and an answer the bank approved. ``what`` is the
    bank's code and text (``30 FORMAT ERROR field=4``), or ``no answer``.
    ``attempts`` counts attempts, ``payments`` the different payments behind
    them. Most attempts first, then by text.
    """
    attempts = {}  # what -> number of attempts
    pays = {}      # what -> set of payment ids
    for p in payments:
        for a in p.attempts:
            if a.result != "failed":
                continue
            exchange = bank.get((p.id, a.number))
            if exchange is None or is_test_card(exchange):
                continue
            if exchange.code is None:
                what = "no answer"
            elif exchange.code in ("00", "51"):
                continue
            else:
                what = f"{exchange.code} {exchange.text}".strip()
            attempts[what] = attempts.get(what, 0) + 1
            pays.setdefault(what, set()).add(p.id)
    return sorted(
        ((what, count, len(pays[what])) for what, count in attempts.items()),
        key=lambda row: (-row[1], row[0]),
    )


def format_amount(cents: int) -> str:
    """Cents as text like ``1234.50`` (integer arithmetic)."""
    sign = "-" if cents < 0 else ""
    whole, rest = divmod(abs(cents), 100)
    return f"{sign}{whole}.{rest:02d}"


def _cell(text: str) -> str:
    return text.replace("|", "\\|")


def daily(payments, bank) -> str:
    """Markdown report for finance, one section for each Moscow-time day.

    A payment belongs to the day (Moscow time) in which it started, with all
    its attempts. Only days with payments, in order. Each section has the
    number of payments, the share that went through, the amount lost (EUR),
    the worst hour (smallest share that went through, the earliest if
    several) and the table of ``problems`` for that day's payments, which is
    left out completely when there are none. Empty text without payments.
    """
    days = {}
    for p in payments:
        days.setdefault(p.start.astimezone(MOSCOW).date(), []).append(p)

    sections = []
    for day in sorted(days):
        group = days[day]
        done = sum(1 for p in group if p.ok)
        lost = sum(p.amount for p in group if not p.ok)
        # smallest exact share ok/total; min() keeps the earliest on a tie
        hour, total, ok, share = min(
            by_hour(group), key=lambda row: Fraction(row[2], row[1])
        )
        lines = [
            f"## {day.isoformat()}",
            "",
            f"- payments: {len(group)}",
            f"- went through: {format_percent(done, len(group))}",
            f"- lost: {format_amount(lost)} EUR",
            f"- worst hour: {hour[11:]} ({share})",
        ]
        rows = problems(group, bank)
        if rows:
            lines += ["", "| problem | attempts | payments |", "| --- | --- | --- |"]
            lines += [f"| {_cell(what)} | {n} | {m} |" for what, n, m in rows]
        sections.append("\n".join(lines) + "\n")
    return "\n".join(sections)


def summary(payments) -> dict:
    """Totals over a list of ``Payment``; amounts are in cents.

    ``lost`` are the payments that never went through.
    """
    payments = list(payments)
    done = [p for p in payments if p.ok]
    lost = [p for p in payments if not p.ok]
    return {
        "payments": len(payments),
        "ok": len(done),
        "lost": len(lost),
        "attempts": sum(len(p.attempts) for p in payments),
        "amount_ok": sum(p.amount for p in done),
        "amount_lost": sum(p.amount for p in lost),
        "ok_share": format_percent(len(done), len(payments)),
    }
