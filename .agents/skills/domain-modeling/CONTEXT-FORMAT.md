# CONTEXT.md Format

## Structure

```md
# {Context Name}

{One or two sentences describing the domain this context covers.}

## Language

**{Canonical term}**:
{A concise definition of the domain concept.}
_Avoid_: {Confusable or noncanonical alternatives}
```

## Rules

- Use one or two sentences to define what a concept is, not implementation details or behavior recipes.
- Prefer one canonical term. Put ambiguous alternatives under `_Avoid_`.
- Include only concepts specific to this product domain; omit general programming terminology.
- Group related terms under headings when the domain naturally divides into subareas.
- Keep CONTEXT.md independent of source-code organization. It records domain language, not an implementation map or technical specification.
- Create the file lazily when the first domain term is resolved; do not populate it with guesses.

## Multiple contexts

Most repositories can use one root `CONTEXT.md`. If the domain has multiple independently-owned contexts, create a root `CONTEXT-MAP.md` that links each context's `CONTEXT.md` and explains only their domain relationships.
