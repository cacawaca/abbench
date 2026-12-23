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


def returned_so_far(returns, order_id):
    total = {}
    for r in returns:
        if r.order_id == order_id:
            for index, quantity in r.items.items():
                total[index] = total.get(index, 0) + quantity
    return total


def allocate(order, already, sku, quantity):
    """Spread a returned quantity over the lines of the order, first line first."""
    items = {}
    for index, line in enumerate(order.lines):
        if line.sku != sku or not quantity:
            continue
        take = min(quantity, line.quantity - already.get(index, 0))
        if take > 0:
            items[index] = take
            quantity -= take
    if quantity:
        raise InvalidInput(f"more {sku} returned than order {order.id} contains")
    return items


def _credit_state(priced, returned):
    """Net per rate and VAT per rate that must have been credited once `returned` is back."""
    net = {}
    for index, line in enumerate(priced.lines):
        part = div_half_up(line.net * returned.get(index, 0), line.quantity)
        net[line.vat] = net.get(line.vat, 0) + part
    return sum(net.values()), {rate: percent_of(amount, rate) for rate, amount in net.items()}


def make_return(returns, invoices, order, priced, items):
    """items: {sku: quantity}. Credits the difference between two cumulative states, so rounding never adds up."""
    if order.status not in ("shipped", "closed"):
        raise WrongStatus(f"order {order.id} is {order.status}, nothing can be returned")
    before = returned_so_far(returns, order.id)
    after = dict(before)
    lines = {}
    for sku, quantity in items.items():
        if quantity <= 0:
            raise InvalidInput("a returned quantity must be positive")
        for index, n in allocate(order, after, sku, quantity).items():
            after[index] = after.get(index, 0) + n
            lines[index] = lines.get(index, 0) + n
    if not lines:
        raise InvalidInput("nothing to return")
    net_before, vat_before = _credit_state(priced, before)
    net_after, vat_after = _credit_state(priced, after)
    day = clock.today()
    vat = {rate: vat_before[rate] - amount for rate, amount in vat_after.items()}
    credit = Invoice(next_number(invoices, day), order.id, order.customer_id, day, net_before - net_after, vat, kind="credit")
    returns.append(Return(order.id, day, lines))
    invoices.append(credit)
    return credit
