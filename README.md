# BrightSignal — Live MT5 Market Signals

২৪টি পেয়ারের লাইভ সিগন্যাল ওয়েব অ্যাপ (PWA)। রিয়েল-টাইম দাম, BUY/SELL স্ট্রেংথ %, 200 EMA ট্রেন্ড, RSI/ADX এবং অটো-ইনপুট জেনারেটর।

> **এই প্রজেক্টে কোনো npm ডিপেন্ডেন্সি নেই, কোনো বিল্ড স্টেপ নেই, কোনো environment variable নেই।** ফাইলগুলো আপলোড করলেই চলবে।

---

## ফাইল স্ট্রাকচার

```
brightsignal/
├── index.html            ← পুরো অ্যাপ (102 KB, static)
├── api/
│   └── live-market.js    ← একমাত্র সার্ভারলেস ফাংশন (২৪ পেয়ারের ডেটা)
├── manifest.webmanifest  ← PWA manifest
├── sw.js                 ← service worker (offline shell)
├── icon.svg              ← অ্যাপ আইকন (ভেক্টর)
├── icon-192.png          ← PWA আইকন ১৯২
├── icon-512.png          ← PWA আইকন ৫১২
├── robots.txt
├── devserver.js          ← লোকাল টেস্টের জন্য ছোট সার্ভার (Vercel-এ লাগে না)
├── vercel.json           ← Vercel কনফিগ
├── render.yaml           ← (অপশনাল) Render-এ হোস্ট করতে চাইলে
└── package.json
```

---

## ধাপ ১ — GitHub-এ আপলোড

1. https://github.com/new → নাম দিন `brightsignal` → **Public** বা Private (দুটোই চলবে) → **Create repository**
2. রিপো পেজে **Add file → Upload files**
3. এই ফোল্ডারের **সব ফাইল** ড্র্যাগ করুন — ⚠️ `api` ফোল্ডারটা সহ (ভেতরে `live-market.js`)
   - ব্রাউজার ফোল্ডার আপলোড সাপোর্ট করে, তাই `api/` সাব-ফোল্ডারটা একসাথে ড্র্যাগ করলেই হবে
   - না পারলে: **Add file → Create new file** → নাম লিখুন `api/live-market.js` → কনটেন্ট পেস্ট করুন
4. Commit message: `BrightSignal v2` → **Commit changes**

> `.gitignore` ছোট ফাইল, চাইলে বাদ দিতে পারেন।

---

## ধাপ ২ — Vercel-এ ডিপ্লয়

1. https://vercel.com/new → **Import Git Repository** → আপনার `brightsignal` রিপো সিলেক্ট করুন
2. সেটিংস **একদম ডিফল্ট রাখুন**:
   - Framework Preset: **Other**
   - Build Command: খালি / ডিফল্ট
   - Output Directory: ডিফল্ট
   - Environment Variables: **কিছু লাগবে না**
   - Root Directory: ডিফল্ট (`./`)
3. **Deploy** চাপুন → ২০–৩০ সেকেন্ডে রেডি

লাইভ URL পাবেন: `https://<project-name>.vercel.app`

> পরে GitHub-এ যেকোনো পরিবর্তন করলে Vercel নিজে থেকেই রি-ডিপ্লয় করবে।

---

## ধাপ ৩ — টেস্ট করার লিংক

| URL | কী দেখাবে |
|---|---|
| `/` | পুরো অ্যাপ |
| `/api/live-market?health=1` | `{"status":"ok","pairs":6,"pairs_with_candles":6,...}` |
| `/api/live-market?symbol=EURUSD` | EURUSD-এর দাম + ক্যান্ডেল + স্ট্যাটস |
| `/api/live-market` | ২৪ পেয়ারের সম্পূর্ণ ডেটা (~১৯০ KB) |
| `/manifest.webmanifest` | PWA manifest |
| `/sw.js` | service worker |

---

## ধাপ ৪ — ফোনে ইনস্টল (PWA)

- **Android (Chrome):** সাইট খুলুন → ডান-উপরের ⋮ → **Add to Home screen / Install app**
- **iPhone (Safari):** সাইট খুলুন → Share (⬆️) → **Add to Home Screen**

ইনস্টল করলে ব্রাউজার বার ছাড়া ফুল-স্ক্রিন অ্যাপের মতো চলবে এবং শেল অফলাইনে ক্যাশ থাকবে (দাম সবসময় লাইভ)।

---

## লোকালি চালানো (ঐচ্ছিক)

```bash
cd brightsignal
node devserver.js        # → http://localhost:3000
```

কোনো `npm install` লাগবে না। Node ১৮+ থাকলেই হবে।

---

## ডেটা সোর্স

- **ক্যান্ডেল (15m, ৫ দিন):** Yahoo Finance chart API
- **লাইভ bid/ask:** Swissquote public quotes (ফরেক্স + মেটাল); ক্রিপ্টো/ইন্ডেক্স/স্টক-এ লাস্ট ক্যান্ডেলের close ব্যবহার হয়

এন্ডপয়েন্টের রেসপন্স ক্যাশ: `s-maxage=8, stale-while-revalidate=30` — অর্থাৎ ৮ সেকেন্ডের বেশি পুরোনো নয়।

---

## ট্রাবলশুটিং

| সমস্যা | কারণ / সমাধান |
|---|---|
| `/` 404 | `index.html` আপলোড হয়নি, বা Root Directory ভুল |
| `/api/live-market` 404 | `api/live-market.js` ফাইলটা `api/` ফোল্ডারের ভেতরে আছে কিনা দেখুন (নাম/অবস্থান exactly এমন হতে হবে) |
| ৫০০ / FUNCTION_INVOCATION_FAILED | Vercel → Project → **Logs** দেখুন |
| দাম আসছে না | Yahoo Finance মাঝে মাঝে রেট-লিমিট করে; কিছুক্ষণ পরে ঠিক হয়ে যায় |
| পুরোনো ভার্সন দেখাচ্ছে | সার্ভিস ওয়ার্কার ক্যাশ — ব্রাউজার রিফ্রেশ বা অ্যাপ রিইনস্টল করুন |

---

© BrightSignal — ব্যক্তিগত ব্যবহারের জন্য। সিগন্যাল শুধু তথ্যের জন্য, বিনিয়োগ পরামর্শ নয়।
