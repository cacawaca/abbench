"""Files made for people outside the company.

Customer numbers never leave in full: only the last two digits are shown
(``c0117`` becomes ``**17``).
"""

import csv

from .reports import format_amount

__all__ = ["mask_customer", "write_refused"]

_COLUMNS = ("payment", "attempt", "customer", "amount", "sent", "ref")


def mask_customer(customer: str) -> str:
    """``c0117`` -> ``**17``. Ids of two characters or less are hidden fully."""
    return "**" + customer[-2:] if len(customer) > 2 else "**"


def write_refused(payments, bank, path, code="30", text=None) -> int:
    """Write the attempts the bank refused as a CSV file for the bank.

    One row for every attempt whose bank answer has this ``code`` and, if
    ``text`` is given, exactly this text, in the order of the time it was
    sent. Attempts missing in the bank log have no answer and are not
    included. Columns: ``payment,attempt,customer,amount,sent,ref``, with a
    head row. ``customer`` is masked, ``amount`` looks like ``1234.50``,
    ``sent`` like ``2026-11-12T14:23:51Z`` (UTC, the time in the bank log) and
    ``ref`` is the code in brackets of the bank log. Returns the number of
    rows written (without the head).
    """
    found = []
    for p in payments:
        for a in p.attempts:
            exchange = bank.get((p.id, a.number))
            if exchange is None or exchange.code != code:
                continue
            if text is not None and exchange.text != text:
                continue
            found.append((exchange.sent, a.start, p.id, a.number, p, exchange))
    found.sort(key=lambda row: row[:4])

    with open(path, "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(_COLUMNS)
        for sent, _, _, number, p, exchange in found:
            writer.writerow([
                p.id,
                number,
                mask_customer(p.customer),
                format_amount(p.amount),
                sent.strftime("%Y-%m-%dT%H:%M:%SZ"),
                exchange.ref,
            ])
    return len(found)
