from dataclasses import dataclass

from .errors import InvalidInput, NotFound

STATUSES = ("active", "paused")


@dataclass
class Supplier:
    id: str
    name: str
    lead_days: int = 7
    status: str = "active"


class Suppliers:
    def __init__(self, suppliers=()):
        self._suppliers = {s.id: s for s in suppliers}

    def __iter__(self):
        return iter(sorted(self._suppliers.values(), key=lambda s: s.id))

    def get(self, supplier_id):
        try:
            return self._suppliers[supplier_id]
        except KeyError:
            raise NotFound(f"no such supplier: {supplier_id}") from None

    def add(self, supplier):
        if supplier.id in self._suppliers:
            raise InvalidInput(f"supplier exists already: {supplier.id}")
        if isinstance(supplier.lead_days, bool) or not isinstance(supplier.lead_days, int) or supplier.lead_days < 0:
            raise InvalidInput(f"lead days must be a whole number from 0, got {supplier.lead_days!r}")
        if supplier.status not in STATUSES:
            raise InvalidInput(f"unknown status: {supplier.status}")
        self._suppliers[supplier.id] = supplier
        return supplier


@dataclass
class Offer:
    supplier_id: str
    sku: str
    price: int  # cents for one piece, also when the supplier sells packs only
    pack: int = 1


def _whole(value, minimum, what):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise InvalidInput(f"{what} must be a whole number of at least {minimum}, got {value!r}")


class Offers:
    def __init__(self, offers=()):
        self._offers = {(o.supplier_id, o.sku): o for o in offers}

    def __iter__(self):
        return iter(sorted(self._offers.values(), key=lambda o: (o.supplier_id, o.sku)))

    def set(self, offer):
        """Adds the offer or replaces the old one of the same supplier for the same product."""
        _whole(offer.price, 1, "price")
        _whole(offer.pack, 1, "pack")
        self._offers[(offer.supplier_id, offer.sku)] = offer
        return offer

    def find(self, supplier_id, sku):
        return self._offers.get((supplier_id, sku))

    def for_sku(self, sku):
        return sorted((o for o in self._offers.values() if o.sku == sku), key=lambda o: (o.price, o.supplier_id))
