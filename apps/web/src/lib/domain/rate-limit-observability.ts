export type RateLimitObservabilitySnapshot = {
  scope: "server-process";
  redisChecks: {
    attempted: number;
    succeeded: number;
    unavailable: number;
    durationMs: {
      total: number;
      average: number;
      max: number;
      last: number;
    };
  };
  responses: {
    rateLimited429: number;
    unavailable503: number;
  };
};
