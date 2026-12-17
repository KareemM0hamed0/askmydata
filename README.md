# AskMyData – اسأل بياناتك 📊

منصة ذكاء أعمال محادثة بالعربي: ارفع CSV/TSV أو الصق بياناتك، واسأل بالعربي، وخد إجابة محسوبة من صفوفك نفسها مع مصدرها وطريقة حسابها.

Arabic-first conversational BI: upload CSV/TSV or paste data, ask in Arabic, get answers computed deterministically from your own rows — with source columns, filters and method shown.

## المميزات / Features
- رفع CSV/TSV أو لصق من جداول البيانات، كشف أنواع الأعمدة، تقرير جودة بيانات (مفقود/مكرر/فريد)
- أسئلة عربية تتحول لمواصفة استعلام منظمة ومتحقق منها وتتحسب حتميًا من الصفوف — **مفيش SQL مولّد بالذكاء الاصطناعي أبدًا**
- إجابات بالمصدر والطريقة، رسوم Canvas (أعمدة/خطي)، بطاقات KPI، اتجاهات وشذوذ إحصائي
- إجابة صريحة لما العمود مش موجود (مثلًا رضا العملاء) بدل اختراع رقم
- لوحات محفوظة، تصدير CSV محمي من حقن الصيغ، مساحات عمل وصلاحيات (أول حساب Super Admin)، خطط بحدود مطبقة على السيرفر ودفع تجريبي
- بيانات تجريبية موسومة بوضوح وقابلة للحذف

## التشغيل / Run
```bash
node server.js   # http://localhost:3000
node test.js     # اختبارات المنطق
```
بيشتغل على Vercel كـserverless function (`api/app.js`) من غير أي مكتبات.

## حدود صريحة / Honest limits
- إعادة بناء مستقلة من نسخة Muse Space، مش الكود الأصلي.
- الحالة في الذاكرة وملف `data.json` محليًا؛ على Vercel الـcold start بيصفّرها — للإنتاج الدائم وصّل Vercel Blob أو قاعدة بيانات.
- رفع Excel ‏(xlsx) مش مدعوم هنا؛ صدّر CSV من Excel وارفعه. الدفع تجريبي بدون بطاقة حقيقية، ومفيش تقارير مجدولة بالإيميل.

المؤلف / Author: **Kareem Mohamed Fawzy** — رخصة MIT.
