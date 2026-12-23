"""Stock is a list of movements; every quantity is derived from it."""
import datetime
from collections import defaultdict
from dataclasses import dataclass
from typing import Optional

from . import clock
from .errors import InvalidInput, NotEnoughStock

NEVER = datetime.date.max


@dataclass
class Movement:
    day: datetime.date
    kind: str  # receive, ship, return, writeoff
    sku: str
    quantity: int  # positive adds, negative removes
    batch: str
    expires: Optional[datetime.date] = None
    order_id: Optional[str] = None


class Stock:
    def __init__(self, movements=(), reservations=None):
        self.movements = list(movements)
        self.reservations = {k: dict(v) for k, v in (reservations or {}).items()}  # order id -> {sku: quantity}

    def on_hand(self, sku):
        return sum(m.quantity for m in self.movements if m.sku == sku)

    def reserved(self, sku):
        return sum(items.get(sku, 0) for items in self.reservations.values())

    def available(self, sku):
        return self.on_hand(sku) - self.reserved(sku)

    def batches(self, sku):
        """[(batch, expires, quantity)] with something left, the first to expire first."""
        quantity = defaultdict(int)
        expires = {}
        for m in self.movements:
            if m.sku != sku:
                continue
            quantity[m.batch] += m.quantity
            if m.expires:
                expires[m.batch] = m.expires
        left = [(batch, expires.get(batch), n) for batch, n in quantity.items() if n > 0]
        return sorted(left, key=lambda b: (b[1] or NEVER, b[0]))

    def receive(self, sku, quantity, batch, expires=None):
        if quantity <= 0:
            raise InvalidInput("a received quantity must be positive")
        if expires and expires <= clock.today():
            raise InvalidInput(f"batch {batch} has expired already ({expires})")
        self.movements.append(Movement(clock.today(), "receive", sku, quantity, batch, expires))

    def write_off(self, sku, quantity, batch):
        left = {b: n for b, _, n in self.batches(sku)}.get(batch, 0)
        if quantity <= 0 or quantity > left:
            raise InvalidInput(f"cannot write off {quantity} of {sku} from batch {batch}: {left} left")
        self.movements.append(Movement(clock.today(), "writeoff", sku, -quantity, batch))

    def reserve(self, order_id, items):
        """All or nothing."""
        for sku, quantity in items.items():
            if self.available(sku) < quantity:
                raise NotEnoughStock(sku, quantity, self.available(sku))
        self.reservations[order_id] = dict(items)

    def release(self, order_id):
        self.reservations.pop(order_id, None)

    def ship(self, order_id):
        items = self.reservations.pop(order_id, {})
        for sku, quantity in items.items():
            for batch, _, left in self.batches(sku):
                take = min(left, quantity)
                self.movements.append(Movement(clock.today(), "ship", sku, -take, batch, order_id=order_id))
                quantity -= take
                if not quantity:
                    break

    def take_back(self, order_id, sku, quantity):
        self.movements.append(Movement(clock.today(), "return", sku, quantity, f"RET-{order_id}", order_id=order_id))
