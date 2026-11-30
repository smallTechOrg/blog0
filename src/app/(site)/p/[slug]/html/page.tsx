import { articleRoute } from '../_lib/article-route';

// SMA-91: deep link to the HTML mode (/p/<slug>/html) — the article page with the interactive
// explainer open on load (Read when the article has no published HTML). Canonical stays /p/<slug>.

export const dynamic = 'force-dynamic';

const route = articleRoute('html');
export const generateMetadata = route.generateMetadata;
export default route.Page;
