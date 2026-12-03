# Architecture review vocabulary

Use these terms consistently in architecture findings.

- **Module:** a cohesive owner of a concept or responsibility.
- **Interface:** the surface callers must understand to use a module.
- **Implementation:** the machinery hidden behind that interface.
- **Depth:** the amount of useful capability behind a relatively small interface.
- **Shallow module:** a module whose interface exposes nearly as much complexity as its implementation.
- **Deep module:** a module that hides substantial implementation detail behind a focused interface.
- **Seam:** a place where behavior can vary or be substituted without changing callers.
- **Adapter:** an implementation that translates an external system into the owning module's interface.
- **Leverage:** the amount of behavior improved by one well-chosen change.
- **Locality:** how much of a concept, invariant, or bug can be understood and changed in one place.

Use the deletion test to distinguish useful depth from extra indirection: remove the suspected module mentally. If understanding and complexity become more concentrated, the module may be shallow. If behavior becomes harder to locate, it may be doing useful work.

Do not invent domain terms. Prefer names already used in Maxer's schema, UI, docs, and code. Read docs/architecture.md and feature documentation before proposing a new owner. The repository had no top-level GLOSSARY.md or docs/adr/ at the time of this review; verify again before each review.
