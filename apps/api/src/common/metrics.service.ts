import { Injectable } from "@nestjs/common";

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

@Injectable()
export class MetricsService {
  private readonly requests = new Map<string, number>();
  private readonly durationBuckets = new Map<string, number[]>();
  private readonly durationSums = new Map<string, number>();
  private readonly durationCounts = new Map<string, number>();

  recordRequest(method: string, route: string, status: number, durationMs: number): void {
    const key = `${method.toUpperCase()}|${route}|${status}`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);

    const durKey = `${method.toUpperCase()}|${route}`;
    const seconds = durationMs / 1000;
    let buckets = this.durationBuckets.get(durKey);
    if (!buckets) {
      buckets = new Array<number>(DURATION_BUCKETS.length).fill(0);
      this.durationBuckets.set(durKey, buckets);
    }
    for (let i = 0; i < DURATION_BUCKETS.length; i += 1) {
      if (seconds <= DURATION_BUCKETS[i]!) {
        buckets[i] = (buckets[i] ?? 0) + 1;
      }
    }
    this.durationSums.set(durKey, (this.durationSums.get(durKey) ?? 0) + seconds);
    this.durationCounts.set(durKey, (this.durationCounts.get(durKey) ?? 0) + 1);
  }

  renderPrometheus(): string {
    const lines: string[] = [
      "# HELP http_requests_total Total HTTP requests handled by RFApp API.",
      "# TYPE http_requests_total counter",
    ];
    for (const [key, count] of this.requests.entries()) {
      const [method, route, status] = key.split("|");
      lines.push(
        `http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`,
      );
    }

    lines.push(
      "# HELP http_request_duration_seconds HTTP request duration histogram in seconds.",
      "# TYPE http_request_duration_seconds histogram",
    );
    for (const [key, buckets] of this.durationBuckets.entries()) {
      const [method, route] = key.split("|");
      for (let i = 0; i < DURATION_BUCKETS.length; i += 1) {
        lines.push(
          `http_request_duration_seconds_bucket{method="${method}",route="${route}",le="${DURATION_BUCKETS[i]}"} ${buckets[i] ?? 0}`,
        );
      }
      const total = this.durationCounts.get(key) ?? 0;
      lines.push(
        `http_request_duration_seconds_bucket{method="${method}",route="${route}",le="+Inf"} ${total}`,
      );
      lines.push(
        `http_request_duration_seconds_sum{method="${method}",route="${route}"} ${(this.durationSums.get(key) ?? 0).toFixed(6)}`,
      );
      lines.push(
        `http_request_duration_seconds_count{method="${method}",route="${route}"} ${total}`,
      );
    }

    lines.push("# HELP process_uptime_seconds Process uptime in seconds.");
    lines.push("# TYPE process_uptime_seconds gauge");
    lines.push(`process_uptime_seconds ${process.uptime().toFixed(2)}`);
    return `${lines.join("\n")}\n`;
  }
}
