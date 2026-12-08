import { parseArgs } from 'node:util';
import { ContentService } from '../src/content/content.service';

const { values } = parseArgs({
  options: {
    trail: { type: 'string' },
    'require-complete': { type: 'boolean', default: false },
  },
  strict: true,
});

const results = new ContentService().checkContent({
  requireComplete: values['require-complete'] ?? false,
  trail: values.trail,
});

let failed = false;
for (const { slug, problems } of results) {
  if (problems.length === 0) {
    console.log(`ok   ${slug}`);
    continue;
  }
  failed = true;
  console.log(`FAIL ${slug}`);
  for (const p of problems) console.log(`  - ${p}`);
}
process.exit(failed ? 1 : 0);
