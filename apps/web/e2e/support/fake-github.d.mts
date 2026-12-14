import type { Server } from 'node:http';

export declare const FAKE_REPO: Readonly<{ owner: string; repo: string; branch: string }>;
export declare const FAKE_REPO_URL: string;
export declare function startFakeGithub(port: number): Promise<Server>;
