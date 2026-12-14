export declare const E2E_STACK: Readonly<{ webPort: number; apiPort: number; githubPort: number }>;
export declare const E2E_WEB_URL: string;
export declare const E2E_API_URL: string;
export declare const E2E_GITHUB_URL: string;
export declare const E2E_DATABASE_URL: string;
export declare const E2E_REDIS_URL: string;
export declare function assertE2eDatabase(raw: string): string;
export declare function assertE2eRedis(raw: string): number;
