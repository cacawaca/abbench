# depot

Back office for a small wholesale shop: products, customers, stock with batches, orders, invoices, returns and reports.
Python standard library only. Data lives in one JSON file.

    python -m depot --db shop.json product add TEA-01 "Green tea" 4.50 --vat 10
    python -m depot --db shop.json stock receive TEA-01 100 --batch B1 --expires 2027-03-01
    python -m depot --db shop.json report sales --from 2026-11-01 --to 2026-11-30

Run the tests with `python -m unittest`.

How prices, discounts and VAT work is fixed in `docs/pricing-contract.md`. How the code is organised is in `docs/architecture.md`.
