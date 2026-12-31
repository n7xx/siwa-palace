const key = "dbd3fb00c44a7d49aee7f8842108d21e";
const host = "siwapalace.com";
const origin = `https://${host}`;
const paths = [
  "/",
  "/rooms",
  "/rooms/preference-single",
  "/rooms/preference-double",
  "/rooms/preference-triple",
  "/book",
  "/about",
  "/destination",
  "/siwa-hotels",
  "/gallery",
  "/faq",
  "/contact",
  "/privacy",
  "/terms",
  "/image-sources",
];
const langs = ["ar", "fr", "de", "it", "es", "ru"];
const urlList = paths.flatMap((p) => [origin + p, ...langs.map((l) => `${origin}${p}?lang=${l}`)]);
const keyRes = await fetch(`${origin}/${key}.txt`);
if (!keyRes.ok || (await keyRes.text()).trim() !== key)
  throw new Error("IndexNow key file is not live on production; deploy first");
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host, key, keyLocation: `${origin}/${key}.txt`, urlList }),
});
console.log("IndexNow", res.status, await res.text());
if (![200, 202].includes(res.status)) process.exit(1);
