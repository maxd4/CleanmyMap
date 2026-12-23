import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const contractFailures = new Counter("uptime_contract_failures");
const origin = __ENV.CMM_K6_BASE_URL;

export const options = {
  scenarios: {
    local_uptime_contract: {
      executor: "shared-iterations",
      vus: 1,
      iterations: 20,
      maxDuration: "30s",
      gracefulStop: "0s",
    },
  },
  thresholds: {
    http_req_failed: ["rate==0"],
    uptime_contract_failures: ["count==0"],
  },
};

export default function () {
  const response = http.get(`${origin}/api/uptime`, {
    tags: { name: "GET /api/uptime" },
    timeout: "5s",
    redirects: 0,
  });
  let payload;
  try {
    payload = response.json();
  } catch {
    payload = null;
  }
  const cacheControl = response.headers["Cache-Control"] ?? "";
  const valid = check(response, {
    "uptime responds 200": (res) => res.status === 200,
    "uptime payload has current contract": () => payload !== null
      && ["ok", "degraded"].includes(payload.status)
      && ["ok", "warning"].includes(payload.optionalStatus)
      && Number.isInteger(payload.criticalConfiguredCount)
      && Number.isInteger(payload.criticalAlertCount),
    "uptime cache policy matches route contract": () => cacheControl.includes("s-maxage=120")
      && cacheControl.includes("stale-while-revalidate=300"),
  });
  if (!valid) contractFailures.add(1);
}
