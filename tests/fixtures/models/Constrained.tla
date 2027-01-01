---- MODULE Constrained ----
EXTENDS Integers
VARIABLE n
Init == n = 0
Next == n' = (n + 1) % 4
Small == n < 4
====
