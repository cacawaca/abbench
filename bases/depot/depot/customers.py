from dataclasses import dataclass

from .errors import InvalidInput, NotFound

TIER_DISCOUNT = {"standard": 0, "silver": 3, "gold": 7}


@dataclass
class Customer:
    id: str
    name: str
    tier: str = "standard"
    email: str = ""

    @property
    def discount(self):
        return TIER_DISCOUNT[self.tier]


class Customers:
    def __init__(self, customers=()):
        self._customers = {c.id: c for c in customers}

    def __iter__(self):
        return iter(sorted(self._customers.values(), key=lambda c: c.id))

    def get(self, customer_id):
        try:
            return self._customers[customer_id]
        except KeyError:
            raise NotFound(f"no such customer: {customer_id}") from None

    def add(self, customer):
        if customer.id in self._customers:
            raise InvalidInput(f"customer exists already: {customer.id}")
        if customer.tier not in TIER_DISCOUNT:
            raise InvalidInput(f"unknown tier: {customer.tier}")
        self._customers[customer.id] = customer
        return customer
