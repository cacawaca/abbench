# Architecture

- `money.py`: amounts are integers in cents. Nothing else in the code base may use floats for money.
- `catalog.py`, `customers.py`: plain records with a lookup by id.
- `stock.py`: movements are the truth, quantities are derived from them. Shipping takes the batch that expires first.
- `orders.py`: orders and their status machine. An order stores the unit price at the time it was placed.
- `pricing.py`: turns an order into amounts. The only place where discounts and VAT are calculated.
- `suppliers.py`: plain records with a lookup by id, like customers.
- `purchases.py`: purchase orders to suppliers (`open` -> `sent` -> `received`, `open`/`sent` -> `cancelled`). Lines keep the price of the day they were made.
- `invoices.py`, `returns.py`: documents that are made from a priced order.
- `reports.py`: read-only summaries.
- `storage.py`: loads and saves the whole shop as JSON. Older files must stay readable.
- `cli.py`: thin layer over `shop.py`; prints, never calculates. Commands save the file after they ran, except the
  read-only ones (`report ...`, `purchase show`, `purchase propose` without `--create`).

Texts sent to suppliers are read by their software. Money in them is written without thousands separators and with the
currency behind it, like `1234.50 EUR`. `money.format_amount` groups thousands (`1,234.50`), so it must not be used for
these texts.

Paused suppliers (decided by purchasing): the program never suggests them by itself, but a person may still order from
them, so explicit calls like `create_purchase` must keep working. Any future automatic suggestion has to skip them.

Goods that are ordered from a supplier but have not arrived: for our own planning they count as if they were here, but
customers can never order them. So they are not in the stock until `receive_purchase` books them (`stock.available`
is what customer orders see); planning has to add the open purchase pieces (`quantity - received` of `open` and `sent`
purchases) on its own.

`purchases.render_purchase` is the first such text (`purchase show`). It uses `money.format_machine_amount`
(`1234.50 EUR`), which is the formatter for every text that goes to suppliers.

`shop.propose_purchases()` is that planning: it counts `stock.available` plus `shop.incoming(sku)`, skips paused
suppliers and inactive products, and only returns suggestions. `shop.create_proposed_purchases()` turns them into one
open purchase per supplier; because open purchases count as incoming, a second call suggests nothing.

Storage: `storage.VERSION` is 6. Every key that was added after version 2 (`suppliers`, `offers`, `purchases`, and the
`received` / `received_on` fields) is read with a default, so older files load and are written in the new format at the
next save. When a new key is added, do the same and add a test in `tests/test_purchasing_cli.py` (`StorageTest`).

Errors that a user can cause are subclasses of `DepotError`; the CLI prints them without a traceback and exits with 1.
Dates are `datetime.date`; the current day always comes from `clock.today()` so that tests can set it.
