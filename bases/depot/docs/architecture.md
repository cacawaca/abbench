# Architecture

- `money.py`: amounts are integers in cents. Nothing else in the code base may use floats for money.
- `catalog.py`, `customers.py`: plain records with a lookup by id.
- `stock.py`: movements are the truth, quantities are derived from them. Shipping takes the batch that expires first.
- `orders.py`: orders and their status machine. An order stores the unit price at the time it was placed.
- `pricing.py`: turns an order into amounts. The only place where discounts and VAT are calculated.
- `invoices.py`, `returns.py`: documents that are made from a priced order.
- `reports.py`: read-only summaries.
- `storage.py`: loads and saves the whole shop as JSON. Older files must stay readable.
- `cli.py`: thin layer over `shop.py`; prints, never calculates.

Errors that a user can cause are subclasses of `DepotError`; the CLI prints them without a traceback and exits with 1.
Dates are `datetime.date`; the current day always comes from `clock.today()` so that tests can set it.
