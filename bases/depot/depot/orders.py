import datetime
from dataclasses import dataclass, field
from typing import Optional

from . import clock
from .errors import InvalidInput, NotFound, WrongStatus

NEXT_STATUS = {
    "draft": {"confirmed", "cancelled"},
    "confirmed": {"shipped", "cancelled"},
    "shipped": {"closed"},
    "closed": set(),
    "cancelled": set(),
}


@dataclass
class OrderLine:
    sku: str
    quantity: int
    unit_price: int
    discount: int = 0  # percent


@dataclass
class Order:
    id: str
    customer_id: str
    created: datetime.date
    lines: list = field(default_factory=list)
    coupon: int = 0  # cents
    status: str = "draft"
    history: list = field(default_factory=list)  # [(day, status)]
    shipped_on: Optional[datetime.date] = None

    def add_line(self, sku, quantity, unit_price, discount=0):
        if self.status != "draft":
            raise WrongStatus(f"order {self.id} is {self.status}, lines can only be added to a draft")
        if quantity <= 0:
            raise InvalidInput("a quantity must be positive")
        if not 0 <= discount <= 100:
            raise InvalidInput("a discount must be between 0 and 100 percent")
        self.lines.append(OrderLine(sku, quantity, unit_price, discount))

    def quantities(self):
        """{sku: quantity}; a product can be on several lines with different discounts."""
        total = {}
        for line in self.lines:
            total[line.sku] = total.get(line.sku, 0) + line.quantity
        return total

    def move_to(self, status):
        if status not in NEXT_STATUS[self.status]:
            raise WrongStatus(f"order {self.id} is {self.status} and cannot become {status}")
        self.status = status
        self.history.append((clock.today(), status))
        if status == "shipped":
            self.shipped_on = clock.today()


class Orders:
    def __init__(self, orders=()):
        self._orders = {o.id: o for o in orders}

    def __iter__(self):
        return iter(sorted(self._orders.values(), key=lambda o: o.id))

    def get(self, order_id):
        try:
            return self._orders[order_id]
        except KeyError:
            raise NotFound(f"no such order: {order_id}") from None

    def create(self, customer_id):
        order = Order(f"O{len(self._orders) + 1:04d}", customer_id, clock.today())
        self._orders[order.id] = order
        return order
