---
title: Offline charts for Markdown and CSV
description: Create bar, line, or scatter charts from Markdown tables and local CSV files.
sidebar:
  label: Offline Charts
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install **Offline Charts** from **Settings → Official plugins** and enable it for your project. Place the cursor in a Markdown table and run **Create offline chart**.

```markdown
| Week | Spending |
| --- | ---: |
| Jun 1 | 42.50 |
| Jun 8 | 55.00 |
```

Choose **Bar** or **Line**, set X to **Week** and Y to **Spending**, then click **Insert chart**. Bar and line charts use row order for X. Y must be numeric. **Scatter** requires numbers on both axes. Changes to the table update the chart in Live Preview or Split.

For CSV, choose **Local CSV** and enter a project path such as `Data/spending.csv`. Use UTF-8, commas, and a header row. The chart checks for file changes while visible.

Settings live in a `lode-chart` block in the note. Lode displays the block as code when the plugin is disabled. Re-enable the plugin to see the chart again. If you move the source table, move its generated marker too.
