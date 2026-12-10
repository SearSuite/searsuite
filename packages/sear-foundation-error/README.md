# @searsuite/sear-foundation-error

Defines public errors with stable codes and diagnostic details.

[API reference](https://searsuite.com/docs/ref/#sear-foundation-error)

## What belongs here

Put an error type or diagnostic contract here when it belongs to the error model shared across SearSuite runtimes. It should work across hosts, expose a stable code and structured details, and preserve an original cause when wrapping a failure. Define domain-specific error subclasses in the packages that own those failures. This package uses only ECMAScript built-ins.

## Repository

Repository: [searsuite/packages/sear-foundation-error](https://github.com/SearSuite/searsuite/tree/main/packages/sear-foundation-error).
