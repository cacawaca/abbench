from dataclasses import dataclass

from .errors import InvalidInput, NotFound

VAT_RATES = (0, 10, 20)


@dataclass
class Product:
    sku: str
    name: str
    price: int
    vat: int = 20
    category: str = "other"
    active: bool = True
    min_stock: int = 0


class Catalog:
    def __init__(self, products=()):
        self._products = {p.sku: p for p in products}

    def __iter__(self):
        return iter(sorted(self._products.values(), key=lambda p: p.sku))

    def __contains__(self, sku):
        return sku in self._products

    def get(self, sku):
        try:
            return self._products[sku]
        except KeyError:
            raise NotFound(f"no such product: {sku}") from None

    def add(self, product):
        if not product.sku or product.sku != product.sku.strip().upper():
            raise InvalidInput(f"a SKU must be upper case without spaces around it: {product.sku!r}")
        if product.sku in self._products:
            raise InvalidInput(f"product exists already: {product.sku}")
        if product.price < 0:
            raise InvalidInput("a price cannot be negative")
        if product.vat not in VAT_RATES:
            raise InvalidInput(f"VAT must be one of {', '.join(map(str, VAT_RATES))}")
        self._products[product.sku] = product
        return product

    def set_price(self, sku, price):
        if price < 0:
            raise InvalidInput("a price cannot be negative")
        product = self.get(sku)
        product.price = price
        return product
