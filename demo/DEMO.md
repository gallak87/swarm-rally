# Cancer mortality figure samples

This swarm uses invented aggregate counts to practice the workflow from a figure question to a reviewable result. The local tasks cover simplified slices of the published figures. All numbers and generated charts are synthetic. The Figure 1 inclusion audit uses its own sample counts. The authors describe how to request the original data from Peru’s Ministry of Health in the paper’s Data Availability statement. [Zafra-Tanaka et al., *Cancer-related mortality in Peru: Trends from 2003 to 2016*, PLOS ONE (2020)](https://doi.org/10.1371/journal.pone.0228867)

From the repository root, run one of these commands with Node. Each prints the sample summary, evidence and rerun instructions. Add `--svg` to write the chart to standard output.

```sh
node demo/reproduce.mjs figure-1-flow
node demo/reproduce.mjs figure-2-trends
node demo/reproduce.mjs figure-3-sites
node demo/reproduce.mjs figure-2-trends --svg > /tmp/sample-trends.svg
```

| Task | Sample check |
| --- | --- |
| Figure 1 inclusion flow | 206 included + 46 excluded = 252 cancer deaths. |
| Figure 2A trend panel | Among women in the 15–49 sample group, 25 cancer deaths out of 100 deaths in 2016 gives 25.0%. |
| Figure 3C site shares | The 2016 sample slice uses 38 cancer deaths among women aged 50+ as the denominator. The largest named site has 10 of those deaths, or 26.3%. |

The source counts are in `demo/synthetic-mortality.json`. `demo/reproduce.mjs` generates the matching SVGs and plain-text submission evidence with the same calculations.
