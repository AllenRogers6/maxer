# Maxer algorithm inventory and replacement plan

**Reviewed areas:** lexical retrieval, semantic retrieval, rank fusion, recommendation scoring/training, job identity resolution, résumé-to-requirement evidence, and occupation matching.

## Already using established algorithms

| Area | Current implementation | Status |
|---|---|---|
| Lexical job retrieval | SQLite FTS5 with its built-in BM25 ranking | Already uses a mature, maintained implementation. Do not replace this with hand-written token frequency scoring. |
| Lexical + semantic result fusion | Reciprocal Rank Fusion (RRF) combines FTS5 and semantic candidate lists | RRF is a published information-retrieval method. Keep it rather than inventing a new score-combination formula; tune and evaluate the configured candidate limits and score weighting. |
| Vector similarity | Cosine similarity over local embedding vectors | A standard mathematical measure, not a proprietary model. Keep it while candidate volume is bounded; add a vector index only after benchmarks justify one. |
| Occupation and skill knowledge | O*NET title, related-occupation, interest, work-value, and transferable-skill datasets | Prefer these maintained occupation taxonomies and their identifiers over expanding hand-maintained title lists. Keep a deterministic fallback for unrecognized titles. |

## Bespoke logic that should be evaluated for replacement

| Area | Current Maxer logic | Mature candidate | Decision |
|---|---|---|---|
| Learned recommendation ranker | Pairwise logistic SGD trained on saved/applied/hidden outcomes, with search-session grouping and a later-session holdout | XGBoost LambdaMART (`rank:ndcg`) or LightGBM LambdaRank | Highest-value candidate for a benchmarked replacement. Do not simply add a dependency and switch: both require correctly grouped query/session examples, sufficient independent pairs, and time-separated validation. Preserve the current model as a rollback baseline until NDCG@k, MRR, precision@k, and recall@k improve on a held-out period. |
| Employer/title and posting similarity | Token overlap, Jaccard-style overlap, normalized titles, URL identity, and explicit employer/location evidence | RapidFuzz for candidate string similarity; Splink for probabilistic record linkage where multiple fields are available | Use RapidFuzz to generate candidate pairs and evaluate Splink only where labelled linkage examples exist. Never auto-merge on title similarity alone. Require source URL/provenance, employer identity, and location evidence to prevent false merges. |
| Job-to-user recommendation features | Hand-authored weighted signals for relevance, qualification, pay, commute, freshness, company, and quality | Keep as a transparent domain feature layer; let a learned ranker combine features after evaluation | These features encode Maxer's product semantics. Replace the optimiser, not the eligibility rules, hard exclusions, or reason explanations. |
| Résumé-to-requirement matching | Phrase/skill equivalence and weighted evidence coverage | Keep deterministic evidence matching; supplement with O*NET/ESCO terminology where identifiers align | A semantic similarity score is not proof of a certification, licence, employment fact, or level of proficiency. Do not use an opaque model to invent qualifications or satisfy hard requirements. |

## Explicitly retain deterministic safety rules

Never delegate these to an ML ranker or similarity model:

- Source access, terms/permission, host allowlists, browser network restrictions, and application capability approvals.
- Hard job exclusions, eligibility, licences/certifications, legal and screening answers.
- Résumé fact confirmation, evidence provenance, and user approval before attaching or submitting documents.
- Exact origin checks, human verification, rate-limit handling, and uncertain submission outcomes.

## Replacement acceptance gate

Before enabling a new ranking or entity-resolution implementation in production:

1. Build a local, anonymized gold set from labelled search sessions and duplicate/non-duplicate posting pairs.
2. Split by user and time window, not random rows. Keep all candidates from a search session in the same split.
3. Compare NDCG@5/@10, MRR, precision@k, recall@k, duplicate false-merge rate, and missed-duplicate rate to the current baseline.
4. Audit explainability and hard-rule invariance: model output must never override deterministic exclusions or permissions.
5. Version the algorithm, feature schema, training window, metrics, and model artifact; provide a deterministic fallback and rollback path.

## References

- [SQLite FTS5 and BM25](https://www.sqlite.org/fts5.html)
- [XGBoost learning to rank / LambdaMART](https://xgboost.readthedocs.io/en/stable/tutorials/learning_to_rank.html)
- [LightGBM ranking objectives](https://lightgbm.readthedocs.io/en/stable/Parameters.html)
- [RapidFuzz string matching](https://rapidfuzz.github.io/RapidFuzz/Usage/process.html)
- [Splink probabilistic record linkage](https://moj-analytical-services.github.io/splink/)

This review is an algorithm inventory and migration gate. It does not claim that the custom Maxer ranker or entity-resolution logic has already been replaced.
