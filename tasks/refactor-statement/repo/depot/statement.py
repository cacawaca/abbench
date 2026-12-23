"""Account statement of one customer: invoices, credit notes and a running balance."""
import html

from . import clock
from .errors import InvalidInput
from .money import format_amount


def customer_statement(shop, customer_id, start=None, end=None, fmt="text", hide_settled=False):
    customer = shop.customers.get(customer_id)
    if fmt not in ("text", "csv", "html"):
        raise InvalidInput(f"unknown format: {fmt}")
    if start and end and start > end:
        raise InvalidInput("the start is after the end")
    opening = 0
    entries = []
    for inv in sorted(shop.invoices, key=lambda i: (i.day, i.number)):
        if inv.customer_id != customer_id:
            continue
        if start and inv.day < start:
            opening += inv.total
            continue
        if end and inv.day > end:
            continue
        entries.append(inv)
    if hide_settled:
        sums = {}
        for inv in entries:
            sums[inv.order_id] = sums.get(inv.order_id, 0) + inv.total
        entries = [inv for inv in entries if sums[inv.order_id] != 0]
    balance = opening
    if fmt == "csv":
        out = "date,number,kind,order,amount,balance\n"
        if opening:
            out += f"{start},,opening,,{opening / 100:.2f},{opening / 100:.2f}\n"
        for inv in entries:
            balance += inv.total
            out += f"{inv.day},{inv.number},{inv.kind},{inv.order_id},{inv.total / 100:.2f},{balance / 100:.2f}\n"
        return out
    if fmt == "html":
        out = f"<h1>Statement for {html.escape(customer.name)}</h1>\n"
        if start or end:
            out += f"<p>{start or 'beginning'} to {end or clock.today()}</p>\n"
        out += "<table>\n"
        if opening:
            out += f'<tr class="opening"><td colspan="4">Opening balance</td><td>{format_amount(opening)}</td></tr>\n'
        for inv in entries:
            balance += inv.total
            cls = ' class="credit"' if inv.kind == "credit" else ""
            out += f"<tr{cls}><td>{inv.day}</td><td>{inv.number}</td><td>{inv.order_id}</td><td>{format_amount(inv.total)}</td><td>{format_amount(balance)}</td></tr>\n"
        if not entries and not opening:
            out += '<tr><td colspan="5">No entries</td></tr>\n'
        out += "</table>\n"
        if balance > 0:
            out += f"<p>Please pay {format_amount(balance)}.</p>\n"
        elif balance < 0:
            out += f"<p>Your credit: {format_amount(-balance)}.</p>\n"
        return out
    out = f"Statement for {customer.name} ({customer.id})\n"
    if start or end:
        out += f"{start or 'beginning'} to {end or clock.today()}\n"
    out += "\n"
    if not entries and not opening:
        out += "No entries\n"
        return out
    if opening:
        out += f"{'':10}  {'Opening balance':22}  {'':>12}  {format_amount(opening):>12}\n"
    last_day = None
    for inv in entries:
        balance += inv.total
        day = str(inv.day) if inv.day != last_day else ""
        last_day = inv.day
        name = ("Credit note " if inv.kind == "credit" else "Invoice ") + inv.number
        out += f"{day:10}  {name:22}  {format_amount(inv.total):>12}  {format_amount(balance):>12}\n"
    out += "\n"
    if balance > 0:
        out += f"Please pay {format_amount(balance)}.\n"
    elif balance < 0:
        out += f"Your credit: {format_amount(-balance)}.\n"
    else:
        out += "Nothing to pay.\n"
    return out
