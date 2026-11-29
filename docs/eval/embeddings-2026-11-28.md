# Embedding & retrieval evaluation — 2026-11-28

Dataset: 30 chunks (15 English, 15 Bangla) across 3 fictional Bangladeshi businesses; 90 queries (30 English, 30 Bangla, 30 Banglish), 60 of them cross-language. Search is scoped per business, as in production.

**Draft dataset.** Written by the build assistant for the harness; it must be extended with the owner's real business pages and real Banglish questions before the decision is final.

> **Offline run:** only lexical configurations were evaluated. Dense/hybrid rows need `CF_ACCOUNT_ID` + `CF_API_TOKEN` (see tools/embedding-eval/README.md). **No embedding decision is made from this run.**

| Configuration | R@5 en | R@5 bn | R@5 Banglish | R@5 cross-lang | Worst slice | MRR@10 | Bytes/vector | Neurons/M tok |
|---|---|---|---|---|---|---|---|---|
| FTS (BM25 proxy) | 50 | 50 | 47 | 23 | **47** | 0.48 | — | — |
| FTS + trigram | 50 | 50 | 50 | 25 | **50** | 0.49 | — | — |
| FTS + trigram + Banglish→Bangla variant | 50 | 50 | 83 | 42 | **50** | 0.55 | — | — |


## Misses (top configuration)

- `S1-bn` "ঢাকার বাইরে ডেলিভারি চার্জ কত?" → expected S1, got S7, S6
- `S2-bn` "বিকাশে পেমেন্ট করা যাবে?" → expected S2, got S6, S10, S8
- `S3-bn` "লার্জ সাইজের শার্টের বুকের মাপ কত?" → expected S3, got S6
- `S4-bn` "শুক্রবার শোরুম কখন খোলে?" → expected S4, got nothing
- `S5-bn` "আপনারা কি মাপ দিয়ে পাঞ্জাবি বানান?" → expected S5, got S9, S8
- `S6-en` "Can I exchange a shirt if the size doesn't fit?" → expected S6, got S3, S2, S5
- `S7-en` "How many days does delivery take inside Dhaka?" → expected S7, got S1, S5, S4
- `S8-en` "How can I track my order?" → expected S8, got S2, S1, S5
- `S9-en` "What is the price of a silk panjabi?" → expected S9, got S5, S4, S1
- `S10-en` "Do you give wholesale prices for bulk orders?" → expected S10, got S2, S5, S1
- `S10-bn-Latn` "onek pis nile paikari dam paoa jabe?" → expected S10, got S9, S6, S8
- `B1-bn` "কিশোরদের জন্য কি পাইথন শেখানো হয়?" → expected B1, got B6, B8, B10
- `B2-bn` "ও লেভেল কম্পিউটার সায়েন্সের মাসিক বেতন কত?" → expected B2, got B9, B10, B6
- `B3-bn` "অনলাইনে কি ক্লাস করা যায়?" → expected B3, got B10, B7, B6
- `B4-bn` "ভর্তির আগে কি একটি ফ্রি ক্লাস করা যাবে?" → expected B4, got B6, B10, B7
- `B5-bn` "কোর্স শেষে কি সার্টিফিকেট দেওয়া হয়?" → expected B5, got B8, B6
- `B6-en` "What documents are needed for admission?" → expected B6, got B3, B2, B1
- `B7-en` "What are the weekend class timings?" → expected B7, got B3, B4, B5
- `B8-en` "Do you refund fees if we leave the course?" → expected B8, got B2, B1, B5
- `B9-en` "Are the teachers qualified?" → expected B9, got B5, B3, B2
- `B9-bn-Latn` "teacher der qualification kemon?" → expected B9, got B5, B1
- `B10-en` "Does my child need a laptop for online classes?" → expected B10, got B3, B2, B1
- `Q1-bn` "এসি সার্ভিসিং করাতে কত টাকা লাগে?" → expected Q1, got Q8, Q6, Q9
- `Q2-bn` "উত্তরায় কি সার্ভিস দেন?" → expected Q2, got Q7, Q6
- `Q3-bn` "মেরামতের পর কি ওয়ারেন্টি আছে?" → expected Q3, got Q8, Q6, Q7
- `Q4-bn` "জরুরি দরকারে রাতে কি টেকনিশিয়ান পাওয়া যাবে?" → expected Q4, got Q10
- `Q5-bn` "কিভাবে টেকনিশিয়ান বুক করবো?" → expected Q5, got Q10, Q9, Q8
- `Q6-en` "Can you fix a leaking water pipe?" → expected Q6, got Q5, Q3, Q4
- `Q6-bn-Latn` "panir pipe leak hoise, thik korben?" → expected Q6, got Q8, Q7, Q10
- `Q7-en` "Do you install ceiling fans?" → expected Q7, got Q5, Q2
- `Q7-bn-Latn` "ceiling fan lagay den?" → expected Q7, got Q5
- `Q8-en` "Do I pay before or after the work?" → expected Q8, got Q3, Q5, Q1
- `Q9-en` "Is there a fee to cancel a booking?" → expected Q9, got Q5, Q1, Q3
- `Q10-en` "How do I know the technician is verified and safe?" → expected Q10, got Q5, Q1, Q4
- `Q10-bn-Latn` "technician ki verified? safe to?" → expected Q10, got Q5, Q3, Q4
