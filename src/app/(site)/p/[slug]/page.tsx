import { articleRoute } from './_lib/article-route';

// Public article at its plain address: opens the article's default mode (src/lib/opens-in.ts).

export const dynamic = 'force-dynamic';

const route = articleRoute('default');
export const generateMetadata = route.generateMetadata;
export default route.Page;
