# Embedding Threshold Validation

Model: `text-embedding-3-small` via live OpenAI embeddings.
Supersession threshold under review: `0.90`.

This is a one-shot live validation of semantic supersession pairs against unrelated same-person distractors. It is separate from the offline benchmark, which uses a deterministic keyword embedder to test ranking and budget-packing logic without model or network variance.

| Case | Supersession pair | Pair cosine | Distractor | Distractor cosine |
|---|---|---:|---|---:|
| Ryan morning drink | Ryan prefers coffee in the morning. -> Ryan now prefers tea in the morning. | 0.792 | Ryan uses Python for prototypes. | 0.399 |
| Priya commute | Priya usually commutes by bus. -> Priya now commutes by train. | 0.865 | Priya uses Postgres for local databases. | 0.442 |
| Alex cloud provider | Alex deploys prototypes on AWS. -> Alex now deploys prototypes on Azure. | 0.831 | Alex writes tests with pytest. | 0.483 |
| Jordan breakfast | Jordan eats oatmeal for breakfast. -> Jordan now eats yogurt for breakfast. | 0.781 | Jordan keeps notes in UTC. | 0.452 |

Mean supersession cosine: `0.817`.
Mean distractor cosine: `0.444`.
Max distractor cosine: `0.483`.

The lowest supersession-pair cosine is 0.781, below the 0.90 default. This contradicts the threshold on this live sample; the default is left unchanged and should be revisited with a larger validation set.
