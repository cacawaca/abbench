"""Returned goods and the credit notes for them."""
import datetime
from dataclasses import dataclass

from . import clock
from .errors import InvalidInput, WrongStatus
from .invoices import Invoice, next_number
from .money import div_half_up, percent_of


@dataclass
class Return:
    order_id: str
    day: datetime.date
    items: dict  # line index -> quantity


def returned_so_far(returns, order, sku):
    total = 0
    for r in returns:
        if r.order_id == order.id:
            total += sum(quantity for index, quantity in r.items.items() if order.lines[index].sku == sku)
    return total


def allocate(order, already, sku, quantity):
    """Spread a returned quantity over the lines of the order, first line first."""
    items = {}
    for index, line in enumerate(order.lines):
        if line.sku != sku or not quantity:
            continue
        take = min(quantity, line.quantity - already)
        if take > 0:
            items[index] = take
            quantity -= take
    if quantity:
        raise InvalidInput(f"more {sku} returned than order {order.id} contains")
    return items


def make_return(returns, invoices, order, priced, items):
    """items: {sku: quantity}"""
    if order.status not in ("shipped", "closed"):
        raise WrongStatus(f"order {order.id} is {order.status}, nothing can be returned")
    lines = {}
    for sku, quantity in items.items():
        if quantity <= 0:
            raise InvalidInput("a returned quantity must be positive")
        lines.update(allocate(order, returned_so_far(returns, order, sku), sku, quantity))
    if not lines:
        raise InvalidInput("nothing to return")
    net = {}
    for index, quantity in lines.items():
        line = priced.lines[index]
        net[line.vat] = net.get(line.vat, 0) + div_half_up(line.net * quantity, line.quantity)
    day = clock.today()
    vat = {rate: -percent_of(amount, rate) for rate, amount in net.items()}
    credit = Invoice(next_number(invoices, day), order.id, order.customer_id, day, -sum(net.values()), vat, kind="credit")
    returns.append(Return(order.id, day, lines))
    invoices.append(credit)
    return credit
