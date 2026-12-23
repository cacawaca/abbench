"""The rules are in docs/pricing-contract.md."""
from dataclasses import dataclass

from .money import percent_of, split


@dataclass
class PricedLine:
    sku: str
    quantity: int
    list_amount: int
    net: int
    vat: int  # rate in percent


@dataclass
class PricedOrder:
    lines: list
    vat_by_rate: dict  # rate -> cents

    @property
    def list_total(self):
        return sum(line.list_amount for line in self.lines)

    @property
    def net(self):
        return sum(line.net for line in self.lines)

    @property
    def discount(self):
        return self.list_total - self.net

    @property
    def vat(self):
        return sum(self.vat_by_rate.values())

    @property
    def total(self):
        return self.net + self.vat


def vat_by_rate(lines):
    net = {}
    for line in lines:
        net[line.vat] = net.get(line.vat, 0) + line.net
    return {rate: percent_of(amount, rate) for rate, amount in sorted(net.items())}


def price_order(order, customer, catalog):
    amounts = []
    for line in order.lines:
        amount = line.unit_price * line.quantity
        amount -= percent_of(amount, line.discount)
        amount -= percent_of(amount, customer.discount)
        amounts.append(amount)
    coupon = min(order.coupon, sum(amounts))
    shares = split(coupon, amounts)
    lines = [
        PricedLine(line.sku, line.quantity, line.unit_price * line.quantity, amount - share, catalog.get(line.sku).vat)
        for line, amount, share in zip(order.lines, amounts, shares)
    ]
    return PricedOrder(lines, vat_by_rate(lines))
