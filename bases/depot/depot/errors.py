class DepotError(Exception):
    """Something the user can fix. The message is shown as it is."""


class NotFound(DepotError):
    pass


class InvalidInput(DepotError):
    pass


class NotEnoughStock(DepotError):
    def __init__(self, sku, wanted, available):
        super().__init__(f"not enough stock for {sku}: wanted {wanted}, available {available}")
        self.sku = sku
        self.wanted = wanted
        self.available = available


class WrongStatus(DepotError):
    pass
