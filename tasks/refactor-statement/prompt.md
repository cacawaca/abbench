`customer_statement` in `depot/statement.py` has grown into one function that nobody wants to touch. Refactor the module:

- No function or method in `depot/statement.py` is longer than 25 lines (from `def` to its last line).
- The calculation is separate from the three output formats, and each format is its own function.
- The signature of `customer_statement` and its output stay exactly the same, byte for byte, including the odd cases.

`tests/test_statement.py` covers only a part of the behaviour, so read carefully. Do not change other modules.
