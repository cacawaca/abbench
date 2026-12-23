import datetime
from dataclasses import dataclass, field
from typing import Optional

from . import clock
from .errors import InvalidInput, NotFound, WrongStatus
from .money import format_amount, format_machine_amount

NEXT_STATUS = {
    "open": {"sent", "cancelled"},
    "sent": {"received", "cancelled"},
    "received": set(),
    "cancelled": set(),
}


@dataclass
class PurchaseLine:
    sku: str
    quantity: int  # pieces, always full packs
    unit_price: int  # cents, as offered on the day the purchase was made
    received: int = 0  # pieces that have arrived so far


@dataclass
class Purchase:
    id: str
    supplier_id: str
    created: datetime.date
    lines: list = field(default_factory=list)
    status: str = "open"
    sent_on: Optional[datetime.date] = None
    received_on: Optional[datetime.date] = None  # the day of the last delivery

    @property
    def total(self):
        """cents"""
        return sum(line.quantity * line.unit_price for line in self.lines)

    def move_to(self, status):
        if status not in NEXT_STATUS[self.status]:
            raise WrongStatus(f"purchase {self.id} is {self.status} and cannot become {status}")
        if status == "cancelled" and any(line.received for line in self.lines):
            raise WrongStatus(f"purchase {self.id} has been delivered in part and cannot be cancelled")
        self.status = status
        if status == "sent":
            self.sent_on = clock.today()
        if status == "received":
            self.received_on = clock.today()

    def check_delivery(self, items):
        """items: {sku: quantity}. Raises unless the purchase is sent and every item fits what is still open."""
        if self.status != "sent":
            raise WrongStatus(f"purchase {self.id} is {self.status}, goods can only arrive for a sent purchase")
        if not items:
            raise InvalidInput("a delivery needs at least one item")
        open_pieces = {line.sku: line.quantity - line.received for line in self.lines}
        for sku, quantity in items.items():
            if sku not in open_pieces:
                raise InvalidInput(f"{sku} is not on purchase {self.id}")
            if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
                raise InvalidInput(f"a quantity must be a whole number of at least 1, got {quantity!r} for {sku}")
            if quantity > open_pieces[sku]:
                raise InvalidInput(f"purchase {self.id}: {quantity} of {sku} arrived, only {open_pieces[sku]} still expected")

    def book_delivery(self, items):
        """Call check_delivery first. Becomes received when nothing is open any more."""
        for line in self.lines:
            line.received += items.get(line.sku, 0)
        if all(line.received == line.quantity for line in self.lines):
            self.move_to("received")


class Purchases:
    def __init__(self, purchases=()):
        self._purchases = {p.id: p for p in purchases}

    def __iter__(self):
        return iter(sorted(self._purchases.values(), key=lambda p: p.id))

    def get(self, purchase_id):
        try:
            return self._purchases[purchase_id]
        except KeyError:
            raise NotFound(f"no such purchase: {purchase_id}") from None

    def create(self, supplier_id, lines):
        purchase = Purchase(f"P{len(self._purchases) + 1:04d}", supplier_id, clock.today(), lines)
        self._purchases[purchase.id] = purchase
        return purchase


def render_purchase(purchase, supplier):
    """The text that is mailed to the supplier. Read by their software: money comes from
    `format_machine_amount` (no thousands separators, currency behind), never from `format_amount`."""
    if supplier.id != purchase.supplier_id:
        raise InvalidInput(f"purchase {purchase.id} is for supplier {purchase.supplier_id}, not {supplier.id}")
    lines = [[line.sku, str(line.quantity), format_machine_amount(line.unit_price),
              format_machine_amount(line.quantity * line.unit_price)] for line in purchase.lines]
    sku_width = max((len(row[0]) for row in lines), default=0)
    quantity_width = max((len(row[1]) for row in lines), default=0)
    parts = [f"PURCHASE ORDER {purchase.id}", f"To: {supplier.name} ({supplier.id})"]
    if purchase.sent_on is not None:
        parts.append(f"Date: {purchase.sent_on.isoformat()}")
    parts.append("")
    parts += [f"{sku.ljust(sku_width)}  {quantity.rjust(quantity_width)} x {price} = {amount}"
              for sku, quantity, price, amount in lines]
    parts += ["", f"Total: {format_machine_amount(purchase.total)}"]
    return "\n".join(parts)


def make_lines(supplier_id, items, offer_for):
    """items: [(sku, quantity)]. `offer_for(supplier_id, sku)` gives the offer or None.
    The same SKU twice is added up first, then rounded up to full packs."""
    if not items:
        raise InvalidInput("a purchase needs at least one item")
    wanted = {}
    for sku, quantity in items:
        if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity < 1:
            raise InvalidInput(f"a quantity must be a whole number of at least 1, got {quantity!r} for {sku}")
        wanted[sku] = wanted.get(sku, 0) + quantity
    lines = []
    for sku, quantity in wanted.items():
        offer = offer_for(supplier_id, sku)
        if offer is None:
            raise InvalidInput(f"supplier {supplier_id} has no offer for {sku}")
        packs = -(-quantity // offer.pack)
        lines.append(PurchaseLine(sku, packs * offer.pack, offer.price))
    return lines
