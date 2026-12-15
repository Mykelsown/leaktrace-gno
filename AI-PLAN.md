# LeakTrace AI layer

Mock-first: every AI piece starts with a fake implementation behind the same interface, then gets swapped for the real one.

## 1. Canary generator

Reads the dataset's columns and value patterns (names, phone formats, Lagos addresses, emails) and generates fake rows that look like the real ones. Each partner gets a different set. Canary emails use a domain I own, so any mail sent to them is a signal too.

## 2. Leak matcher

Leaked files rarely come back clean. Columns get renamed, values get reformatted, rows get sampled. The matcher:
- maps the leaked file's columns to the original schema (AI does the fuzzy mapping),
- normalises values (phone formats, case, spacing),
- looks for each partner's canaries and scores the match,
- returns the license, matched count and a confidence from 0 to 100, ready for `FileLeakReport`.

## 3. Confirm data leak from internet

A button on each dataset: "Confirm data leak from internet". It runs a search job and answers either "match found" with the evidence, or "no match in the sources checked".

How it searches:
- **Canaries are the search terms.** A canary value exists nowhere else, so finding one online is strong proof. Real customer data is never sent to any search service.
- **Sources:** a web search API, GitHub code search, public paste site feeds, and breach alert services for the canary email domain. Mail arriving at a canary inbox counts as a hit too.
- **AI agent:** plans the searches, opens candidate pages, downloads samples where allowed, runs the matcher, and writes a short summary.
- **Result:** if the match is strong, it prepares a leak report for the owner to approve before anything goes on-chain.

Limits to be honest about in the demo: it only covers public sources it can reach. Dark web markets and private groups need specialist feeds, so the answer is "not found in these sources", never "not leaked". It respects each site's terms and rate limits.

## 4. Investigator agent (gnomcp)

Reads the realm through gnomcp, collects the license, the partner's signed receipt and the matcher's evidence, and drafts the leak report text. The owner approves before it's filed.

## Stack

- Realm: Gno on Gno.land
- Web app: React and Tailwind, Adena wallet for signing
- AI service: Node and TypeScript, an LLM for column mapping, search planning and summaries
