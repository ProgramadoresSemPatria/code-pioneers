export type TrailContent = {
  slug: string;
  name: string;
  modules: {
    key: string;
    title: string;
    lessons: { key: string; title: string; type: 'TEXT' | 'VIDEO' }[];
  }[];
};

export declare function loadTrail(slug: string): TrailContent;
export declare function loadAnswerKey(slug: string): { statement: string; correctOption: string }[];
export declare function challengeTitle(slug: string): string;
export declare function mockComprehensionLevel(): number;
