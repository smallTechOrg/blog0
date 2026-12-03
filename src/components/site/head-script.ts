// The root layout's pre-paint script (spec/ui.md §1 rule 4), kept in its own module so a unit test
// can run it against a fake window/document.
//
// Theme (divergence 16, SMA-68): a stored 'light'|'dark' choice wins, otherwise the OS preference —
// and, until the visitor picks one with the toggle, the page follows the OS live (it flips when the OS does).
// Typing (UI review 2026-10-20; SMA-25 adds /p/<slug>): every load of /, /archive, /about or an
// article's Read page without reduced motion marks
// `data-typing`, so additions.css keeps the page's text unpainted until PageTyper takes over
// (`data-typer`); a 2.5 s timeout sets `data-typer` anyway if hydration never arrives.
// SMA-122: not when the visitor has already seen that page typed (localStorage 'blog0.typed', the
// list components/design/motion.ts keeps; every mode of an article is one page, /p/<slug>).

export const THEME_SCRIPT = `(function(){try{var w=window,d=document.documentElement,t=null;try{t=w.localStorage.getItem('blog0.theme')}catch(e){}
if(t!=='light'&&t!=='dark'){t=w.matchMedia&&w.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}
d.setAttribute('data-theme',t);
try{var mq=w.matchMedia&&w.matchMedia('(prefers-color-scheme: dark)');
if(mq&&mq.addEventListener){mq.addEventListener('change',function(e){var s=null;try{s=w.localStorage.getItem('blog0.theme')}catch(x){}
if(s==='light'||s==='dark')return;d.setAttribute('data-theme',e.matches?'dark':'light')})}}catch(e){}
var reduce=!!(w.matchMedia&&w.matchMedia('(prefers-reduced-motion: reduce)').matches);
var p=w.location.pathname.replace(/\\/+$/,'')||'/';
var k=(p.match(/^\\/p\\/[^/]+/)||[p])[0],seen=false;try{var ty=JSON.parse(w.localStorage.getItem('blog0.typed')||'[]');seen=ty&&typeof ty.indexOf==='function'&&ty.indexOf(k)>=0}catch(e){}
if(!reduce&&!seen&&(p==='/'||p==='/archive'||p==='/about'||/^\\/p\\/[^/]+(?:\\/read)?$/.test(p))){d.dataset.typing='1';w.setTimeout(function(){d.setAttribute('data-typer','')},2500)}
}catch(e){}})();`;

/* Where the site header ends, measured while the page is parsed — right after the masthead's HTML,
   before the page's own — into --head-top on <html>. A deck (or Listen sheet) the page opens on is
   server-rendered and paints before any JavaScript runs: it sits under the header from its first
   paint, instead of covering it until hydration measures (the header "adjusting" on a cold load). */
export const HEAD_TOP_SCRIPT = `try{var h=document.querySelector('.sitehead');if(h)document.documentElement.style.setProperty('--head-top',Math.max(0,Math.round(h.getBoundingClientRect().bottom))+'px')}catch(e){}`;
