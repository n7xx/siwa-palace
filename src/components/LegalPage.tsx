import { Link } from "@tanstack/react-router";
import { PageIntro, PageShell } from "@/components/SiteChrome";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";

// Public legal pages. English and Arabic are maintained here; other
// interface languages show the English text. Content states only what
// the site verifiably does today: no invented cancellation windows,
// fees, or payment promises. Payment arrangements and stay policies
// are confirmed directly by the lodge, so these pages point to that
// confirmation instead of restating numbers that can change.
type Section = { heading: string; body: string[] };
type LegalCopy = {
  eyebrow: string;
  title: string;
  lead: string;
  updated: string;
  sections: Section[];
  contactHeading: string;
  contactBody: string;
  contactCta: string;
};

const PRIVACY_EN: LegalCopy = {
  eyebrow: "Siwa Palace",
  title: "Privacy Policy",
  lead: "How Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt handles the information you share through siwapalace.com.",
  updated: "Last updated: 18 December 2026",
  sections: [
    {
      heading: "What we collect",
      body: [
        "Account details: your name and email address, and a securely hashed password if you register with email. Passwords are never stored in plain text.",
        "Google sign-in: if you choose it, Google shares your basic profile (name, email address, and profile picture if you have one) so we can create or sign in to your account. We do not receive your Google password.",
        "Stay requests and bookings: guest name, contact details, dates, number of guests, room choice, and any special requests you write.",
        "Messages: the name, email address, and text you send through the contact form.",
        "Technical and security data: IP address, browser information, and security logs, including the result of the Cloudflare Turnstile check that protects our forms from automated abuse.",
      ],
    },
    {
      heading: "How we use it",
      body: [
        "To create and secure your account, manage your stay request or booking, and confirm your stay directly with you.",
        "To send transactional email about your account and booking, such as confirmation and account messages, in the language you selected.",
        "To protect the website and our guests from fraud, abuse, and unauthorized access.",
        "We do not sell your personal information, and this website does not use advertising trackers.",
      ],
    },
    {
      heading: "Cookies and local storage",
      body: [
        "We use a session cookie to keep you signed in. Your language, currency, and theme preferences are stored locally in your browser. These are needed for the site to work as you set it; clearing your browser storage removes the preferences.",
      ],
    },
    {
      heading: "Service providers",
      body: [
        "A small number of providers process data only to run this website: Google for optional sign-in, Cloudflare Turnstile for form protection, Resend for sending our email, and our hosting provider for the server and encrypted backups. Each provider handles data under its own privacy terms.",
      ],
    },
    {
      heading: "How long we keep it",
      body: [
        "Account and booking records are kept while your account is active and as needed to manage stays, meet legal and accounting duties, and resolve disputes. Security logs are kept for a limited period. You may ask us to delete your account and personal information; records we must keep by law are retained only for that purpose.",
      ],
    },
    {
      heading: "Your choices",
      body: [
        "You may ask to see, correct, or delete the personal information we hold about you, and you may stop using Google sign-in at any time from your Google account settings. Contact us using the details below and we will respond to your request.",
      ],
    },
    {
      heading: "Changes to this policy",
      body: [
        "If this policy changes, the updated version will be published on this page with a new date above.",
      ],
    },
  ],
  contactHeading: "Contact",
  contactBody: "Questions about this policy or your information:",
  contactCta: "Contact Siwa Palace",
};

const PRIVACY_AR: LegalCopy = {
  eyebrow: "Siwa Palace",
  title: "سياسة الخصوصية",
  lead: "كيف يتعامل Siwa Palace Ecolodges Houses في واحة سيوة بمصر مع المعلومات التي تشاركها عبر siwapalace.com.",
  updated: "آخر تحديث: 18 ديسمبر 2026",
  sections: [
    {
      heading: "ما الذي نجمعه",
      body: [
        "بيانات الحساب: الاسم والبريد الإلكتروني، وكلمة مرور محفوظة بصورة مشفرة آمنة إذا سجلت بالبريد. لا تحفظ كلمات المرور أبدا كنص واضح.",
        "تسجيل الدخول بجوجل: إذا اخترته، تشارك جوجل بيانات ملفك الأساسية (الاسم والبريد الإلكتروني والصورة إن وجدت) حتى ننشئ حسابك أو نسجل دخولك. لا تصلنا كلمة مرور جوجل الخاصة بك.",
        "طلبات الإقامة والحجوزات: اسم الضيف وبيانات التواصل والتواريخ وعدد الضيوف واختيار الغرفة وأي طلبات خاصة تكتبها.",
        "الرسائل: الاسم والبريد الإلكتروني ونص الرسالة التي ترسلها من نموذج التواصل.",
        "البيانات التقنية والأمنية: عنوان IP ومعلومات المتصفح وسجلات الأمان، ومنها نتيجة فحص Cloudflare Turnstile الذي يحمي نماذجنا من الإساءة الآلية.",
      ],
    },
    {
      heading: "كيف نستخدمها",
      body: [
        "لإنشاء حسابك وتأمينه، وإدارة طلب إقامتك أو حجزك، وتأكيد إقامتك معك مباشرة.",
        "لإرسال رسائل البريد الخاصة بحسابك وحجزك، مثل رسائل التأكيد والحساب، باللغة التي اخترتها.",
        "لحماية الموقع وضيوفنا من الاحتيال والإساءة والدخول غير المصرح به.",
        "لا نبيع معلوماتك الشخصية، ولا يستخدم هذا الموقع أدوات تتبع إعلانية.",
      ],
    },
    {
      heading: "ملفات تعريف الارتباط والتخزين المحلي",
      body: [
        "نستخدم ملف جلسة لإبقائك مسجل الدخول. وتحفظ تفضيلات اللغة والعملة والمظهر محليا في متصفحك. هذه ضرورية لعمل الموقع كما ضبطته، ومسح تخزين المتصفح يزيل التفضيلات.",
      ],
    },
    {
      heading: "مقدمو الخدمة",
      body: [
        "عدد صغير من المقدمين يعالج البيانات فقط لتشغيل هذا الموقع: جوجل لتسجيل الدخول الاختياري، وCloudflare Turnstile لحماية النماذج، وResend لإرسال بريدنا، ومقدم الاستضافة للخادم والنسخ الاحتياطية المشفرة. كل مقدم يتعامل مع البيانات وفق شروط الخصوصية الخاصة به.",
      ],
    },
    {
      heading: "مدة الاحتفاظ",
      body: [
        "تحفظ سجلات الحساب والحجز طوال نشاط حسابك وبقدر الحاجة لإدارة الإقامات والوفاء بالواجبات القانونية والمحاسبية وحل النزاعات. وتحفظ سجلات الأمان لمدة محدودة. يمكنك طلب حذف حسابك ومعلوماتك الشخصية، والسجلات التي يجب الاحتفاظ بها قانونا تبقى لهذا الغرض فقط.",
      ],
    },
    {
      heading: "اختياراتك",
      body: [
        "يمكنك طلب الاطلاع على معلوماتك الشخصية لدينا أو تصحيحها أو حذفها، ويمكنك إيقاف تسجيل الدخول بجوجل في أي وقت من إعدادات حساب جوجل. تواصل معنا بالبيانات التالية وسنرد على طلبك.",
      ],
    },
    {
      heading: "تغييرات هذه السياسة",
      body: ["إذا تغيرت هذه السياسة، تنشر النسخة المحدثة في هذه الصفحة مع تاريخ جديد بالأعلى."],
    },
  ],
  contactHeading: "التواصل",
  contactBody: "لأي سؤال عن هذه السياسة أو معلوماتك:",
  contactCta: "تواصل مع Siwa Palace",
};

const TERMS_EN: LegalCopy = {
  eyebrow: "Siwa Palace",
  title: "Terms of Stay",
  lead: "The terms that apply when you use siwapalace.com and request a stay at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
  updated: "Last updated: 18 December 2026",
  sections: [
    {
      heading: "Stay requests and confirmation",
      body: [
        "Submitting a request on this website asks the lodge to confirm availability and rates for your dates. A stay is confirmed only when the lodge confirms it directly to you. Until then, no room is held as a confirmed booking.",
        "Room descriptions, photographs, and prices shown on the website are presented in good faith and may be updated. The details in your direct confirmation from the lodge are the ones that apply to your stay.",
      ],
    },
    {
      heading: "Payment",
      body: [
        "Any deposit or payment arrangement is agreed and confirmed directly with the lodge. Never send payment to an account or link that did not come from the lodge through its official contact routes on this website.",
      ],
    },
    {
      heading: "Changes and cancellation",
      body: [
        "To change or cancel a confirmed stay, contact the lodge as early as possible through the official contact routes. The change and cancellation conditions that apply are those stated in your confirmation from the lodge.",
      ],
    },
    {
      heading: "Your account",
      body: [
        "Keep your sign-in details private and tell us if you believe your account was used without permission. You are responsible for activity under your account until you notify us.",
      ],
    },
    {
      heading: "Using this website",
      body: [
        "Use the website only for genuine stay enquiries and bookings. Do not attempt to disrupt the site, access other guests' information, or submit false details. We may refuse requests that misuse the site.",
      ],
    },
    {
      heading: "Photographs and content",
      body: [
        "Some photographs on this website are labeled illustrative views of Siwa Oasis and do not depict the lodge rooms. Owner photographs are shown when available. Website content belongs to Siwa Palace or its licensors and may not be reused commercially without permission.",
      ],
    },
    {
      heading: "Changes to these terms",
      body: [
        "If these terms change, the updated version will be published on this page with a new date above. The terms in effect when your stay was confirmed apply to that stay.",
      ],
    },
  ],
  contactHeading: "Contact",
  contactBody: "Questions about these terms or your stay:",
  contactCta: "Contact Siwa Palace",
};

const TERMS_AR: LegalCopy = {
  eyebrow: "Siwa Palace",
  title: "شروط الإقامة",
  lead: "الشروط التي تسري عند استخدام siwapalace.com وطلب إقامة في Siwa Palace Ecolodges Houses بواحة سيوة في مصر.",
  updated: "آخر تحديث: 18 ديسمبر 2026",
  sections: [
    {
      heading: "طلبات الإقامة والتأكيد",
      body: [
        "إرسال طلب من هذا الموقع يعني أن تطلب من الفندق تأكيد التوفر والأسعار لتواريخك. لا تؤكد الإقامة إلا عندما يؤكدها الفندق لك مباشرة. وقبل ذلك لا تحجز غرفة كحجز مؤكد.",
        "أوصاف الغرف والصور والأسعار المعروضة في الموقع تقدم بحسن نية وقد تحدث. والتفاصيل الواردة في تأكيدك المباشر من الفندق هي التي تسري على إقامتك.",
      ],
    },
    {
      heading: "الدفع",
      body: [
        "أي عربون أو ترتيب دفع يتفق عليه ويؤكد مباشرة مع الفندق. لا ترسل أبدا دفعا إلى حساب أو رابط لم يصلك من الفندق عبر طرق التواصل الرسمية في هذا الموقع.",
      ],
    },
    {
      heading: "التغيير والإلغاء",
      body: [
        "لتغيير إقامة مؤكدة أو إلغائها، تواصل مع الفندق في أقرب وقت عبر طرق التواصل الرسمية. وشروط التغيير والإلغاء التي تسري هي المذكورة في تأكيدك من الفندق.",
      ],
    },
    {
      heading: "حسابك",
      body: [
        "حافظ على سرية بيانات دخولك وأخبرنا إذا اعتقدت أن حسابك استخدم دون إذن. أنت مسؤول عن النشاط على حسابك حتى تخطرنا.",
      ],
    },
    {
      heading: "استخدام هذا الموقع",
      body: [
        "استخدم الموقع فقط لاستفسارات وحجوزات إقامة حقيقية. لا تحاول تعطيل الموقع أو الوصول إلى معلومات ضيوف آخرين أو إرسال بيانات غير صحيحة. يجوز لنا رفض الطلبات التي تسيء استخدام الموقع.",
      ],
    },
    {
      heading: "الصور والمحتوى",
      body: [
        "بعض الصور في هذا الموقع موسومة كمناظر توضيحية لواحة سيوة ولا تصور غرف الفندق. وتعرض صور المالك عند توفرها. محتوى الموقع ملك لـ Siwa Palace أو مرخصيه ولا يجوز إعادة استخدامه تجاريا دون إذن.",
      ],
    },
    {
      heading: "تغييرات هذه الشروط",
      body: [
        "إذا تغيرت هذه الشروط، تنشر النسخة المحدثة في هذه الصفحة مع تاريخ جديد بالأعلى. والشروط السارية وقت تأكيد إقامتك هي التي تسري عليها.",
      ],
    },
  ],
  contactHeading: "التواصل",
  contactBody: "لأي سؤال عن هذه الشروط أو إقامتك:",
  contactCta: "تواصل مع Siwa Palace",
};

export function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const { lang } = useI18n();
  const { data } = useStore();
  const email = data.settings.contact.email;
  const copy =
    kind === "privacy"
      ? lang === "ar"
        ? PRIVACY_AR
        : PRIVACY_EN
      : lang === "ar"
        ? TERMS_AR
        : TERMS_EN;
  return (
    <PageShell>
      <PageIntro eyebrow={copy.eyebrow} title={copy.title} lead={copy.lead} />
      <section className="mx-auto max-w-3xl px-5 pb-20 lg:px-8">
        <p className="text-sm text-muted-foreground">{copy.updated}</p>
        {copy.sections.map((section) => (
          <div key={section.heading} className="mt-10">
            <h2 className="font-display text-3xl">{section.heading}</h2>
            {section.body.map((paragraph) => (
              <p key={paragraph} className="mt-3 leading-relaxed text-foreground/80">
                {paragraph}
              </p>
            ))}
          </div>
        ))}
        <div className="mt-12 border-t border-border pt-8">
          <h2 className="font-display text-3xl">{copy.contactHeading}</h2>
          <p className="mt-3 leading-relaxed text-foreground/80">{copy.contactBody}</p>
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {email ? (
              <a
                href={`mailto:${email}`}
                className="border-b border-copper pb-1 text-sm uppercase tracking-[0.16em]"
              >
                <bdi>{email}</bdi>
              </a>
            ) : null}
            <Link
              to="/contact"
              className="border-b border-copper pb-1 text-sm uppercase tracking-[0.16em]"
            >
              {copy.contactCta}
            </Link>
          </p>
        </div>
      </section>
    </PageShell>
  );
}
