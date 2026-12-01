# Embedding & retrieval evaluation — 2026-11-29

Dataset: 30 chunks (15 English, 15 Bangla) across 3 fictional Bangladeshi businesses; 90 queries (30 English, 30 Bangla, 30 Banglish), 60 of them cross-language. Search is scoped per business, as in production.

**Draft dataset.** Written by the build assistant for the harness; it must be extended with the owner's real business pages and real Banglish questions before the decision is final.

Embedding API calls: 12, cached inputs reused: 0, approx. tokens embedded: 11266 (≈5.2 neurons).

| Configuration | R@5 en | R@5 bn | R@5 Banglish | R@5 cross-lang | Worst slice | MRR@10 | Bytes/vector | Neurons/M tok |
|---|---|---|---|---|---|---|---|---|
| FTS (BM25 proxy) | 50 | 50 | 47 | 23 | **47** | 0.48 | — | — |
| FTS + trigram | 50 | 50 | 50 | 25 | **50** | 0.49 | — | — |
| FTS + trigram + Banglish→Bangla variant | 50 | 50 | 83 | 42 | **50** | 0.55 | — | — |
| embeddinggemma-2 @256 dense | 100 | 100 | 100 | 100 | **100** | 0.93 | 520 | 154 |
| embeddinggemma-2 @256 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.66 | 520 | 154 |
| embeddinggemma-2 @256 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.70 | 520 | 154 |
| embeddinggemma-2 @512 dense | 100 | 100 | 100 | 100 | **100** | 0.94 | 1032 | 154 |
| embeddinggemma-2 @512 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.65 | 1032 | 154 |
| embeddinggemma-2 @512 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.69 | 1032 | 154 |
| embeddinggemma-2 @768 dense | 100 | 100 | 100 | 100 | **100** | 0.95 | 1544 | 154 |
| embeddinggemma-2 @768 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.66 | 1544 | 154 |
| embeddinggemma-2 @768 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.70 | 1544 | 154 |
| embeddinggemma-2 (no prompt) @256 dense | 100 | 100 | 100 | 100 | **100** | 0.93 | 520 | 154 |
| embeddinggemma-2 (no prompt) @256 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.65 | 520 | 154 |
| embeddinggemma-2 (no prompt) @256 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.70 | 520 | 154 |
| embeddinggemma-2 (no prompt) @512 dense | 100 | 100 | 100 | 100 | **100** | 0.93 | 1032 | 154 |
| embeddinggemma-2 (no prompt) @512 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.65 | 1032 | 154 |
| embeddinggemma-2 (no prompt) @512 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.70 | 1032 | 154 |
| embeddinggemma-2 (no prompt) @768 dense | 100 | 100 | 100 | 100 | **100** | 0.94 | 1544 | 154 |
| embeddinggemma-2 (no prompt) @768 hybrid (dense+FTS+trigram) | 83 | 90 | 100 | 87 | **83** | 0.66 | 1544 | 154 |
| embeddinggemma-2 (no prompt) @768 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.71 | 1544 | 154 |
| bge-m3 @1024 dense | 100 | 100 | 93 | 97 | **93** | 0.92 | 2056 | 1075 |
| bge-m3 @1024 hybrid (dense+FTS+trigram) | 83 | 90 | 93 | 83 | **83** | 0.64 | 2056 | 1075 |
| bge-m3 @1024 hybrid + Banglish variant | 83 | 90 | 100 | 87 | **83** | 0.70 | 2056 | 1075 |

## Decision

**Selected: embeddinggemma-2 @256 dense**: the cheapest configuration (storage first, then neurons) whose worst language slice reaches Recall@5 ≥ 80% and is within 5 points of the best (100%).

Schema consequence: `embedding halfvec(256)`, embedding model `embeddinggemma-2`.

## Misses (top configuration)

