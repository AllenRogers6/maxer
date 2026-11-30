# Labor-market insights

Maxer separates national occupation forecasts from cross-country labor-market indicators.

## Data sources

- **United States · BLS**: occupation-level employment projections for 2025–2035, annual openings, May 2025 employment estimates, and annual wages. These rankings are specific to the United States.
- **World Bank / ILO**: world aggregate or a selected country, using annual unemployment, youth unemployment, labor-force participation, employment-to-population, and broad employment-sector indicators. The series are primarily ILO modelled estimates distributed by the World Bank.

World Bank indicators provide labor-market context. They are not job-ad counts, vacancy forecasts, wage estimates, or occupation-specific projections. The latest available year can differ by indicator and may be revised. Maxer displays the observation year beside each value and compares it with an earlier observation when available.

In Preferences, choose **United States · BLS occupation projections** or **World Bank / ILO**, then choose **World aggregate** or **Select a country**. Country selection uses ISO-3 codes and the World Bank country catalogue. A bundled country list remains available if the catalogue endpoint cannot be reached.

The refresh interval controls when Maxer rechecks a source; it does not change the source's publication schedule. The background worker must be running for scheduled refreshes.

## Workspace-derived insights

These signals use job postings stored by the current Maxer workspace, not national statistics. The U.S. BLS view also adds a separate overlooked-occupation ranking: roles in the upper quartile of annual openings that are not among the 30 fastest-growing occupations. It is intended to expose steady replacement-demand pathways beyond headline growth rates:

- **Under-the-radar discovery score**: match score (65%), exact-title rarity in the active collection (20%), and recency (15%). The list can include up to 20 opportunities with match, rarity, recency, and multi-source evidence labels.
- **Category momentum**: active postings first seen in the most recent 30 days compared with the preceding 30 days.
- **New-employer signals**: employers first seen in the latest 30-day period with at least two active postings.
- **Skill signals**: frequency across job descriptions from the latest 90 days compared with the preceding 90 days. The fit-lift value compares skill frequency in postings scoring at least 70 with frequency across all recent postings.

These are descriptive signals for the local collection. They can be affected by enabled sources, search coverage, duplicate handling, posting availability, and sample size. Small samples should not be treated as proof of broad market demand.


## Pay context in job decisions

The Job Decision Brief preserves the posted amount and pay period, then calculates an annualized equivalent only when the currency is recognized and the pay period is explicit. The conversion assumptions are 2,080 paid hours, 260 paid workdays, 52 paid weeks, or 12 months per year. Hourly, daily, and weekly equivalents are full-time estimates, not promises about the employer's actual schedule or annual earnings. Maxer does not convert currencies.

Description pay is shown separately from structured feed pay. Ranges identified as bonus, commission, on-target earnings, or equity are not used as base-wage comparisons. Ambiguous periods and incomplete ranges are not forced into an annual comparison.

When the BLS provider is selected and a cached snapshot is available, the Jobs Decision Workspace shows a national occupational median wage only for an exact normalized job-title match to a BLS occupation. It also shows that occupation's projected annual openings and employment growth as separate context. No fuzzy title mapping is used. A missing exact match does not imply that an occupation has no comparable wage data; it means Maxer cannot safely identify the right BLS occupation automatically.

BLS comparisons are national, not metropolitan or employer-specific. They are descriptive reference points, not pay offers, salary recommendations, or predictions of what an individual candidate will earn. Confirm the employer's base pay, variable compensation, hours, benefits, location, and eligibility details before deciding.
