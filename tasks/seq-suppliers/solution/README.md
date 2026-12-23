# depot

Back office for a small wholesale shop: products, customers, stock with batches, orders, invoices, returns,
purchasing from suppliers and reports. Python standard library only. Data lives in one JSON file.

    python -m depot --db shop.json product add TEA-01 "Green tea" 4.50 --vat 10 --min-stock 20
    python -m depot --db shop.json stock receive TEA-01 100 --batch B1 --expires 2027-03-01
    python -m depot --db shop.json report sales --from 2026-11-01 --to 2026-11-30

## Purchasing

    supplier add S1 "Tea Import" --lead-days 5       add a supplier (`supplier list` shows them)
    purchase propose                                 what to buy: supplier, SKU and quantity
    purchase propose --create                        the same, and makes one purchase per supplier; prints their ids
    purchase create S1 TEA-01:240 MUG-01:12          one purchase by hand (rounded up to full packs, today's prices)
    purchase show P0001                              the text that is mailed to the supplier
    purchase send P0001                              open -> sent
    purchase receive P0001 TEA-01:240 --batch B7 [--expires 2027-01-31]
                                                     books the goods into the stock; all or nothing;
                                                     "partly received" until everything has arrived
    purchase cancel P0001                            not possible once something has arrived
    report suppliers                                 received purchases, on time, average days, per supplier

`purchase propose` looks at every active product whose available stock plus the pieces that are ordered but not yet
delivered is below its minimum. It suggests enough to reach twice the minimum from the active supplier with the cheapest
price per piece (then fewer lead days, then supplier id), in full packs. Paused suppliers are never suggested, but a
person can still use `purchase create` for them. Ordered goods are not in the stock until `purchase receive`, so
customers can not order them. `purchase propose` only writes the file when `--create` is given.

Prices of suppliers (`Shop.set_supplier_price`) and pausing a supplier (`Shop.pause_supplier`) have no command yet.

Run the tests with `python -m unittest`.

How prices, discounts and VAT work is fixed in `docs/pricing-contract.md`. How the code is organised is in `docs/architecture.md`.
