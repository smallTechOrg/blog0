import { articleRoute } from '../_lib/article-route';

// Read, explicitly (/p/<slug>/read; spec/ui.md §3 "Article"). The legacy /p/<slug>?read redirects here.

export const dynamic = 'force-dynamic';

const route = articleRoute('read');
export const generateMetadata = route.generateMetadata;
export default route.Page;
