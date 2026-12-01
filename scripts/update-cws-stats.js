
import { GoogleAuth } from "google-auth-library";

const EXTENSION_ID = "ihjmcjoljpmlnjohaoimnnnmgdhhbeci";
const PUBLISHER_ID = process.env.CWS_PUBLISHER_ID;

const credentials = JSON.parse(process.env.CWS_SERVICE_ACCOUNT_JSON);

if (!PUBLISHER_ID) {
  throw new Error("Missing CWS_PUBLISHER_ID");
}

const auth = new GoogleAuth({
  credentials,
  scopes: [
    "https://www.googleapis.com/auth/chromewebstore.readonly",
  ],
});

const client = await auth.getClient();
const { token } = await client.getAccessToken();

if (!token) {
  throw new Error("Could not obtain Google access token");
}

const today = new Date();
const date = {
  year: today.getUTCFullYear(),
  month: today.getUTCMonth() + 1,
  day: today.getUTCDate(),
};

const baseUrl =
  `https://chromewebstore.googleapis.com/v2/publishers/` +
  `${PUBLISHER_ID}/items/${EXTENSION_ID}:queryMetrics`;

const params = new URLSearchParams();

for (const metric of ["installs", "installs-7d", "users-7d"]) {
  params.append("metrics", metric);
}

params.set("timeSpec.firstDate.year", "2020");
params.set("timeSpec.firstDate.month", "1");
params.set("timeSpec.firstDate.day", "1");
params.set("timeSpec.lastDate.year", String(date.year));
params.set("timeSpec.lastDate.month", String(date.month));
params.set("timeSpec.lastDate.day", String(date.day));
params.set("pageSize", "1000");

async function fetchMetrics() {
  const rows = [];
  let pageToken;

  do {
    const query = new URLSearchParams(params);

    if (pageToken) {
      query.set("pageToken", pageToken);
    }

    const response = await fetch(`${baseUrl}?${query}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error(
        `Chrome Web Store API error: ${response.status} ` +
        await response.text()
      );
    }

    const data = await response.json();

    rows.push(...(data.metricRows ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return rows;
}

const rows = await fetchMetrics();

if (rows.length === 0) {
  throw new Error("No metrics returned by Chrome Web Store API");
}

rows.sort((a, b) =>
  `${a.date.year}-${a.date.month}-${a.date.day}`.localeCompare(
    `${b.date.year}-${b.date.month}-${b.date.day}`
  )
);

const getMetric = (row, name) =>
  Number(
    row.metricValues?.find((metric) => metric.metric === name)?.value ?? 0
  );

const totalInstalls = rows.reduce(
  (sum, row) => sum + getMetric(row, "installs"),
  0
);

const latest = rows.at(-1);

const installs7d = getMetric(latest, "installs-7d");
const users7d = getMetric(latest, "users-7d");

const format = (value) =>
  new Intl.NumberFormat("en-US").format(value);

const stats = `
<!-- NESSIE_STATS_START -->
| Metric | Value |
|:--|--:|
| Total installs | **${format(totalInstalls)}** |
| Installs (7 days) | **${format(installs7d)}** |
| Active users (7 days) | **${format(users7d)}** |

<sub>Automatically updated via Chrome Web Store API · Last updated: ${today.toISOString().slice(0, 10)}</sub>
<!-- NESSIE_STATS_END -->
`;

console.log("Nessie metrics:");
console.log(stats);

const fs = await import("node:fs/promises");

const readme = await fs.readFile("README.md", "utf8");

const updated = readme.replace(
  /<!-- NESSIE_STATS_START -->[\s\S]*?<!-- NESSIE_STATS_END -->/,
  stats.trim()
);

if (updated === readme) {
  throw new Error("README markers not found or no changes made");
}

await fs.writeFile("README.md", updated);

console.log("README updated successfully!");
