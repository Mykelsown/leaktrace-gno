# The problem LeakTrace solves

Companies share the same customer data with many partners. Leaks through those partners are now close to half of all breaches, they cost millions, and the company that shared the data is held liable. The tracing trick that names the leaker already exists and works. What is missing is evidence that the leaker cannot dispute. LeakTrace adds that.

*Research compiled December 2026. Each figure links to its source. "Reported by" marks figures I could only find in secondary coverage, not in the original report.*

## 1. Leaks through partners are now about half of all breaches

| Figure | Source |
|---|---|
| **48%** of breaches involved a third party, up 60% in one year | [Verizon 2026 DBIR, press release](https://www.verizon.com/about/news/breach-industry-wide-dbir-finds) (May 19, 2026) |
| The year before: **30%**, double the **15%** of the year before that | [Verizon 2025 DBIR, press release](https://www.verizon.com/about/news/2025-data-breach-investigations-report) (April 23, 2025) |
| **69%** of people affected by breaches Kroll handled were hit through a third party (June 2025 to June 2026) | [Kroll Data Breach Outlook 2026, press release](https://www.kroll.com/en/newsroom/7-out-of-10-individuals-hit-by-data-breaches-via-third-party) (Oct 22, 2026) |
| **69%** of surveyed organizations had a breach in the past 12 months; **34%** more than once | Same Kroll release (survey of 250 leaders) |
| Many people learn their data was held by companies they had never heard of | [Help Net Security on the Kroll report](https://www.helpnetsecurity.com/2026/10/28/kroll-third-party-data-breaches-insurance-claims-report/) |

So in three years, partner leaks went from 15% to 48% of breaches. The two 69% figures from Kroll measure different things (people affected, organizations surveyed), so they shouldn't be merged.

## 2. Leaks are expensive and slow to find

| Figure | Source |
|---|---|
| **$4.44M** global average cost of a breach | [IBM Cost of a Data Breach 2025](https://newsroom.ibm.com/2025-07-30-ibm-report-13-of-organizations-reported-breaches-of-ai-models-or-applications,-97-of-which-reported-lacking-proper-ai-access-controls) |
| **$10.22M** US average, a record | Same |
| **241 days** on average to identify and contain a breach | Same |
| **$4.91M** and **267 days** for breaches through vendors and the supply chain, the slowest of any cause | Reported by [Infosecurity Magazine](https://www.infosecurity-magazine.com/news/data-breach-costs-fall/) and [Barracuda](https://blog.barracuda.com/2025/09/02/survey-global-decline-data-breach-costs); not in IBM's press release |

## 3. Companies often can't say which partner leaked

- **22%** of companies didn't know whether they had a third-party data breach in the past year, and **59%** had had a breach caused by a vendor. Reported by [SecurityWeek](https://www.securityweek.com/third-party-risks-rising-cyber-threat-research-shows/) from the Ponemon and Opus study. This is a 2018 survey, so it is old.
- **31%** of companies could not determine the cause of their breaches ([Ponemon for Keeper, 2018](https://www.keepersecurity.com/assets/pdf/Keeper-2018-Ponemon-Report.pdf)).

## 4. The owner is held liable for the partner's leak

- **EU (GDPR):** Poland fined McDonald's Polska **€4.02M** over a leak caused by its processor's misconfigured server, including **€387,738** for not supervising that processor. The processor itself was fined €43,680 ([EDPB](https://www.edpb.europa.eu/news/national-news/2025/polish-sa-administrative-fine-eur-4-022-773-mcdonalds-polska-sp-z-oo-and_it)).
- **US:** The FTC fined Facebook a record **$5B** in 2019, mainly over user data reached by third-party app developers without proper checks ([FTC](https://ftc.gov/news-events/press-releases/2019/07/ftc-imposes-5-billion-penalty-sweeping-new-privacy-restrictions)).
- **Nigeria (NDPA):** Penalties go up to **2% of annual gross revenue** or ₦10M, whichever is greater. Reported by [Vanguard](https://www.vanguardngr.com/2026/02/poor-data-privacy-how-online-scams-unsolicited-ads-score-nigerias-digital-economy-low/amp/), which also reports the NDPC investigating over 400 complaints against digital lenders. This matters for LeakTrace's demo dataset, *Lagos loan applicants*.

## 5. One partner's weakness exposes many companies' data

- **Snowflake, 2024:** Attackers used stolen credentials, some taken from contractors' PCs, to reach customer accounts at AT&T, Ticketmaster, Santander and others. Mandiant notified **165** organizations ([Cloud Security Alliance](https://cloudsecurityalliance.org/blog/2025/05/07/unpacking-the-2024-snowflake-data-breach), [Bloomberg](https://www.bloomberg.com/news/articles/2024-07-12/at-t-hack-part-of-snowflake-customer-cyberattack-campaign)). AT&T said nearly all of its wireless customers' call and text records were taken.

## 6. The tracing method already works. Its weak point is the evidence.

Giving each recipient a slightly different copy, then checking which version leaked, is old and proven:

- **Elections Alberta, April 2026.** A voter list published by The Centurion Project was traced to the Republican Party of Alberta's copy. Elections Alberta says each copy carries security features that identify who received it ([Elections Alberta](https://www.elections.ab.ca/?p=16834)). News reports say investigators matched fake names planted in the list to that party's 2025 copy ([Global News](https://globalnews.ca/news/11823997/alberta-elector-list-breach/), [CTV](https://www.ctvnews.ca/edmonton/article/albertas-privacy-commissioner-calls-for-law-changes-after-alleged-voter-list-breach/)). A court ordered the database shut down, and three investigations followed.
- **Mailing-list rental.** List owners have long planted decoy names to catch renters who reuse a list without paying, and rental terms say so ([Peachtree Data terms](https://www.peachtreedata.com/list-rental-terms/), [NonProfit PRO](https://www.nonprofitpro.com/article/privacy-usage-issues-list-rental-27369/2/)).
- The method has a name: the **canary trap** ([Wikipedia](https://en.wikipedia.org/wiki/Canary_trap)).

**The gap.** In every one of these cases, the record of who got which copy sits in the data owner's private files. The accused partner can say the owner edited them afterwards. A regulator, court or insurer has to trust one side.

## How LeakTrace closes the gap

| Today | With LeakTrace |
|---|---|
| Fake rows are planted by hand and tracked in a private spreadsheet | Every partner copy gets its own canary rows, written in the dataset's own style |
| The record of who got which copy can be edited by the owner | Each license is recorded on Gno.land before the copy is released, with the partner's wallet and a hash of their copy. The partner signs a one-time request to download it. |
| Matching a leaked file by hand breaks when columns are renamed or reformatted | Leak check maps renamed and reordered columns and matches reformatted values |
| The finding is a private claim | The report is filed on-chain. The realm checks it against the license, and anyone can read it on gnoweb. |

## How to read these numbers

- **Different measures.** Verizon counts confirmed breaches. Kroll counts people affected in its own cases, and separately surveys organizations. IBM measures cost. They shouldn't be added together.
- **Vendor bias.** Some third-party surveys come from companies that sell third-party risk tools. This brief leaves out figures that appear only in those, including the 90% from ProcessUnity and the 36% from SecurityScorecard that are in the earlier notes.
- **Undercounting.** Many leaks are never found or never disclosed, so the real share is likely higher.
- **Not checked against the source:** the 81% figure from TechRadar in the earlier notes, and the $4.91M and 267-day IBM figures, which appear only in secondary coverage.
