# @searsuite/sear-foundation-utils

Provides shared algorithms and guards for spreadsheet and editor packages. Invalid A1 coordinates and unsafe GCD operands raise a `SearError` with the input values in its details.

- A1 cell references, column labels, and formula sheet-name quoting.
- Excel wildcard tokenization and regex literal escaping.
- Safe-integer GCD, error functions, and formula value helpers.
- Structural checks, deep equality, and renderer color allocation.

[API reference](https://searsuite.com/docs/ref/#sear-foundation-utils)

## What belongs here

Put reusable algorithms, conversions, or guards here when their behavior is independent of editor state, host services, and domain-specific policies. Use ECMAScript built-ins and package-local definitions, with `foundation-error` as the sole permitted package dependency for validation errors. Shared protocol types belong with their semantic owners.

## Repository

Repository: [searsuite/packages/sear-foundation-utils](https://github.com/SearSuite/searsuite/tree/main/packages/sear-foundation-utils).
