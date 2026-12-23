"""Account statement of one customer: invoices, credit notes and a running balance."""
import html
from dataclasses import dataclass

from . import clock
from .errors import InvalidInput
from .money import format_amount


@dataclass
class Statement:
    customer: object
    start: object
    end: object
    opening: int
    entries: list  # [(invoice, balance after it)]

    @property
    def balance(self):
        return self.entries[-1][1] if self.entries else self.opening

    @property
    def empty(self):
        return not self.entries and not self.opening

    @property
    def period(self):
        return f"{self.start or 'beginning'} to {self.end or clock.today()}" if self.start or self.end else None


def _without_settled(invoices):
    sums = {}
    for inv in invoices:
        sums[inv.order_id] = sums.get(inv.order_id, 0) + inv.total
    return [inv for inv in invoices if sums[inv.order_id] != 0]


def _collect(shop, customer, start, end, hide_settled):
    own = sorted((i for i in shop.invoices if i.customer_id == customer.id), key=lambda i: (i.day, i.number))
    opening = sum(i.total for i in own if start and i.day < start)
    shown = [i for i in own if not (start and i.day < start) and not (end and i.day > end)]
    if hide_settled:
        shown = _without_settled(shown)
    balance = opening
    entries = []
    for inv in shown:
        balance += inv.total
        entries.append((inv, balance))
    return Statement(customer, start, end, opening, entries)


def _closing(balance):
    if balance > 0:
        return f"Please pay {format_amount(balance)}."
    return f"Your credit: {format_amount(-balance)}." if balance < 0 else None


def _csv(s):
    out = "date,number,kind,order,amount,balance\n"
    if s.opening:
        out += f"{s.start},,opening,,{s.opening / 100:.2f},{s.opening / 100:.2f}\n"
    for inv, balance in s.entries:
        out += f"{inv.day},{inv.number},{inv.kind},{inv.order_id},{inv.total / 100:.2f},{balance / 100:.2f}\n"
    return out


def _html_row(inv, balance):
    cls = ' class="credit"' if inv.kind == "credit" else ""
    cells = (inv.day, inv.number, inv.order_id, format_amount(inv.total), format_amount(balance))
    return f"<tr{cls}>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>\n"


def _html(s):
    out = f"<h1>Statement for {html.escape(s.customer.name)}</h1>\n"
    out += f"<p>{s.period}</p>\n" if s.period else ""
    out += "<table>\n"
    if s.opening:
        out += f'<tr class="opening"><td colspan="4">Opening balance</td><td>{format_amount(s.opening)}</td></tr>\n'
    out += "".join(_html_row(inv, balance) for inv, balance in s.entries)
    out += '<tr><td colspan="5">No entries</td></tr>\n' if s.empty else ""
    out += "</table>\n"
    closing = _closing(s.balance)
    return out + (f"<p>{closing}</p>\n" if closing else "")


def _text_rows(s):
    if s.opening:
        yield "", "Opening balance", "", format_amount(s.opening)
    last_day = None
    for inv, balance in s.entries:
        day = str(inv.day) if inv.day != last_day else ""
        last_day = inv.day
        name = ("Credit note " if inv.kind == "credit" else "Invoice ") + inv.number
        yield day, name, format_amount(inv.total), format_amount(balance)


def _text(s):
    out = f"Statement for {s.customer.name} ({s.customer.id})\n"
    out += f"{s.period}\n" if s.period else ""
    if s.empty:
        return out + "\nNo entries\n"
    rows = "".join(f"{day:10}  {name:22}  {amount:>12}  {balance:>12}\n" for day, name, amount, balance in _text_rows(s))
    return f"{out}\n{rows}\n{_closing(s.balance) or 'Nothing to pay.'}\n"


FORMATS = {"text": _text, "csv": _csv, "html": _html}


def customer_statement(shop, customer_id, start=None, end=None, fmt="text", hide_settled=False):
    customer = shop.customers.get(customer_id)
    if fmt not in FORMATS:
        raise InvalidInput(f"unknown format: {fmt}")
    if start and end and start > end:
        raise InvalidInput("the start is after the end")
    return FORMATS[fmt](_collect(shop, customer, start, end, hide_settled))
