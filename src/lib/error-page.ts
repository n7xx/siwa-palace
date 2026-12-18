export function renderErrorPage(status: 404 | 500 | 502 | 503 | 504 = 502): string {
  const notFound = status === 404;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><title>Siwa Palace · ${status}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#2b140d;color:#fff7e8;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
body:before{content:"";position:fixed;inset:0;opacity:.18;background:repeating-linear-gradient(45deg,transparent 0 22px,#d99a5b 22px 24px,transparent 24px 46px),repeating-linear-gradient(-45deg,transparent 0 22px,#7fb3a3 22px 24px,transparent 24px 46px)}
.card{position:relative;width:min(680px,100%);text-align:center;padding:44px 28px;border:1px solid #d99a5b66;border-radius:32px;background:#3a1c11e6;box-shadow:0 24px 70px #0008}
.yaz{width:80px;height:80px;margin:auto;display:grid;place-items:center;border:1px solid #d99a5b99;border-radius:50%;background:#531e0e;color:#f2b879;font-size:48px}
.code{letter-spacing:.35em;color:#f2b879;font-weight:700}.en{direction:ltr;color:#f7e3c8}h1{font-size:clamp(30px,6vw,48px);line-height:1.25;margin:14px 0}p{line-height:1.8;color:#f7e3c8}.rule{color:#d99a5b;letter-spacing:.4em;margin:26px}.actions{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}a{padding:13px 24px;border-radius:999px;text-decoration:none;font-weight:700}.primary{background:#e8a15c;color:#2b140d}.secondary{border:1px solid #d99a5b99;color:#fff7e8}a:focus-visible{outline:3px solid #f2b879;outline-offset:4px}
</style></head><body><main class="card"><div class="yaz" aria-hidden="true">ⵣ</div><p class="code">SIWA PALACE · ${status}</p>
<h1>${notFound ? "الطريق ده تاه بين النخيل" : "بوابة الواحة بتستريح لحظة"}</h1><p>${notFound ? "الصفحة دي مش موجودة. ارجع للرئيسية أو شوف الغرف." : "حاول تاني بعد شوية، أو ارجع للرئيسية وكمل رحلتك."}</p>
<p class="en">${notFound ? "This page does not exist." : "The oasis gate is resting for a moment. Please try again shortly."}</p><div class="rule" aria-hidden="true">◆ ⵣ ◆</div>
<div class="actions">${notFound ? '<a class="primary" href="/rooms">شوف الغرف</a>' : '<a class="primary" href="">حاول مرة تانية</a>'}<a class="secondary" href="/">العودة للرئيسية</a></div></main></body></html>`;
}
