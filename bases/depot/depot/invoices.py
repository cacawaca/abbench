import datetime
from dataclasses import dataclass

from . import clock
from .errors import WrongStatus
from .money import format_amount
from .textfmt import table


@dataclass
class Invoice:
    number: str
    order_id: str
    customer_id: str
    day: datetime.date
    net: int
    vat_by_rate: dict
    kind: str = "invoice"  # or credit

    @property
    def total(self):
        return self.net + sum(self.vat_by_rate.values())


def next_number(invoices, day):
    this_year = [i for i in invoices if i.day.year == day.year]
    return f"{day.year}-{len(this_year) + 1:05d}"


def make_invoice(invoices, order, priced):
    if order.status not in ("shipped", "closed"):
        raise WrongStatus(f"order {order.id} is {order.status}, only shipped orders are invoiced")
    if any(i.order_id == order.id and i.kind == "invoice" for i in invoices):
        raise WrongStatus(f"order {order.id} has an invoice already")
    day = clock.today()
    invoice = Invoice(next_number(invoices, day), order.id, order.customer_id, day, priced.net, dict(priced.vat_by_rate))
    invoices.append(invoice)
    return invoice


def render_invoice(invoice, customer, priced):
    rows = [[line.sku, str(line.quantity), format_amount(line.net), f"{line.vat}%"] for line in priced.lines]
    parts = [
        f"{invoice.kind.upper()} {invoice.number}    {invoice.day}",
        f"{customer.name} ({customer.id})",
        "",
        table(["SKU", "Qty", "Net", "VAT"], rows, right={1, 2, 3}),
        "",
        f"Net {format_amount(invoice.net)}",
    ]
    parts += [f"VAT {rate}% {format_amount(amount)}" for rate, amount in sorted(invoice.vat_by_rate.items()) if rate]
    parts.append(f"Total {format_amount(invoice.total)}")
    return "\n".join(parts)
