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
        "Reservations: guest name, email, phone, country or arrival details if you provide them, dates, guests, room and rate choice, price and terms shown at booking, status, and any special requests you write.",
        "Payment records: USD amount, status, payment deadline and the Tab payment reference if the hotel verifies an advance payment in Tab. Card details are not entered or stored on this website.",
        "Messages: the name, email address, phone number if you provide one, subject, and text you send through the contact form.",

        "Technical and security data: IP address, browser information, and security logs, including the result of the Cloudflare Turnstile check that protects our forms from automated abuse.",
      ],
    },
    {
      heading: "How we use it",
      body: [
        "To create and secure your account, save and manage your reservation, show its status, verify advance payment when required, and communicate with you about the stay.",
        "To send transactional email about your account and booking, such as confirmation and account messages, in the language you selected.",
        "To protect the website and our guests from fraud, abuse, and unauthorized access.",
        "We do not sell your personal information, and this website does not use advertising trackers.",
      ],
    },
    {
      heading: "Cookies and local storage",
      body: [
        "We use a session cookie to keep you signed in. Language and theme preferences, and limited booking lookup or draft details, may be stored locally in your browser so the site works as you set it. Clearing browser storage removes these local items.",
      ],
    },
    {
      heading: "Service providers",
      body: [
        "Providers process data only to run the service you use: Google for optional sign-in, Cloudflare Turnstile for form protection when enabled, Resend for email, Tab when the hotel sends you a Tab payment link, and our hosting and backup providers for the server and encrypted backups. If you open a payment link, the payment provider receives the details needed for that payment under its own privacy terms.",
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
        "الحجوزات: اسم الضيف والبريد والهاتف وبيانات الدولة أو الوصول إذا أدخلتها، والتواريخ والضيوف واختيار الغرفة والسعر، والسعر والشروط المعروضة وقت الحجز، والحالة، وأي طلبات خاصة تكتبها.",
        "سجلات الدفع: المبلغ بالدولار الأمريكي والحالة ومهلة الدفع ومرجع دفع خارجي إذا تحقق الفندق من دفع مقدم. لا تدخل بيانات البطاقة أو تحفظ على هذا الموقع.",
        "الرسائل: الاسم والبريد الإلكتروني ورقم الهاتف إذا أدخلته والموضوع ونص الرسالة التي ترسلها من نموذج التواصل.",

        "البيانات التقنية والأمنية: عنوان IP ومعلومات المتصفح وسجلات الأمان، ومنها نتيجة فحص Cloudflare Turnstile الذي يحمي نماذجنا من الإساءة الآلية.",
      ],
    },
    {
      heading: "كيف نستخدمها",
      body: [
        "لإنشاء حسابك وتأمينه، وحفظ حجزك وإدارته وعرض حالته، والتحقق من الدفع المقدم عند الحاجة، والتواصل معك بشأن الإقامة.",
        "لإرسال رسائل البريد الخاصة بحسابك وحجزك، مثل رسائل التأكيد والحساب، باللغة التي اخترتها.",
        "لحماية الموقع وضيوفنا من الاحتيال والإساءة والدخول غير المصرح به.",
        "لا نبيع معلوماتك الشخصية، ولا يستخدم هذا الموقع أدوات تتبع إعلانية.",
      ],
    },
    {
      heading: "ملفات تعريف الارتباط والتخزين المحلي",
      body: [
        "نستخدم ملف جلسة لإبقائك مسجل الدخول. وقد تحفظ تفضيلات اللغة والمظهر وبيانات محدودة للبحث عن حجز أو مسودة حجز محليا في متصفحك حتى يعمل الموقع كما ضبطته. ومسح تخزين المتصفح يزيل هذه العناصر المحلية.",
      ],
    },
    {
      heading: "مقدمو الخدمة",
      body: [
        "يعالج مقدمو الخدمة البيانات فقط لتشغيل الخدمة التي تستخدمها: جوجل لتسجيل الدخول الاختياري، وCloudflare Turnstile لحماية النماذج عند تفعيله، وResend للبريد، وTab عندما يرسل لك الفندق رابط دفع Tab، ومقدمو الاستضافة والنسخ الاحتياطي للخادم والنسخ المشفرة. وإذا فتحت رابط دفع، يتلقى مقدم الدفع البيانات اللازمة لذلك الدفع وفق شروط الخصوصية الخاصة به.",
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
  lead: "The terms that apply when you use siwapalace.com and make a reservation at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
  updated: "Last updated: 18 December 2026",
  sections: [
    {
      heading: "Reservations and confirmation",
      body: [
        "When you submit a reservation, the website saves it with a reference and status. Pending or Awaiting payment is not a confirmed stay, even if the dates are temporarily held in the booking system. A stay is confirmed only when the reservation status says Confirmed or the hotel confirms it directly to you.",
        "All prices and payments are in USD only. Rooms, prices and terms shown during booking are the options currently published in the hotel booking system and may change for new reservations. The room, dates, price and cancellation and payment terms saved with your reservation are the details that apply to that reservation.",
      ],
    },
    {
      heading: "Payment",
      body: [
        "All prices and payments are in USD only. The rate you choose shows whether payment is at the property, a deposit, or full prepayment. Card details are not entered on this website. If advance payment is required, the hotel sends a Tab Advance Booking payment link for your reservation and may set a deadline; pay on Tab before that deadline; an unpaid Awaiting payment reservation may expire after that deadline. Only use a payment link received from the hotel for your reservation reference, and keep the payment receipt. The hotel updates the reservation after verifying the payment.",

      ],
    },
    {
      heading: "Changes and cancellation",
      body: [
        "You can review a reservation in Manage your booking with its reference and booking email. Cancellation is available there only when the page offers it for that reservation. The cancellation and refund conditions saved with your rate apply; a refund, if due, is processed by the hotel or payment provider and is not completed merely by cancelling on the website. Contact the hotel for changes that the website does not offer.",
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
  lead: "الشروط التي تسري عند استخدام siwapalace.com وإجراء حجز في Siwa Palace Ecolodges Houses بواحة سيوة في مصر.",
  updated: "آخر تحديث: 18 ديسمبر 2026",
  sections: [
    {
      heading: "الحجوزات والتأكيد",
      body: [
        "عند إرسال حجز، يحفظه الموقع برقم مرجعي وحالة. حالة «قيد الانتظار» أو «بانتظار الدفع» ليست إقامة مؤكدة، حتى لو حجزت التواريخ مؤقتا في نظام الحجز. لا تؤكد الإقامة إلا عندما تظهر حالة الحجز «مؤكد» أو يؤكدها الفندق لك مباشرة.",
        "كل الأسعار والمدفوعات بالدولار الأمريكي فقط. الغرف والأسعار والشروط المعروضة أثناء الحجز هي الخيارات المنشورة حاليا في نظام حجز الفندق وقد تتغير للحجوزات الجديدة. والغرفة والتواريخ والسعر وشروط الإلغاء والدفع المحفوظة مع حجزك هي التفاصيل التي تسري على ذلك الحجز.",
      ],
    },
    {
      heading: "الدفع",
      body: [
        "كل الأسعار والمدفوعات بالدولار الأمريكي فقط. يوضح السعر الذي تختاره ما إذا كان الدفع عند الوصول أو عربونا أو دفعا كاملا مقدما. لا تدخل بيانات البطاقة على هذا الموقع. وإذا كان الدفع المقدم مطلوبا، يرسل الفندق رابط دفع Tab Advance Booking خاصا بحجزك وقد يحدد مهلة، فادفع على Tab قبل تلك المهلة؛ وقد ينتهي حجز «بانتظار الدفع» غير المدفوع بعد تلك المهلة. استخدم فقط رابط دفع وصلك من الفندق لرقم مرجع حجزك واحتفظ بإيصال الدفع. ويحدث الفندق الحجز بعد التحقق من الدفع.",

      ],
    },
    {
      heading: "التغيير والإلغاء",
      body: [
        "يمكنك مراجعة الحجز في «إدارة حجزك» برقمه المرجعي وبريد الحجز. ولا يتوفر الإلغاء هناك إلا عندما تعرضه الصفحة لذلك الحجز. وتسري شروط الإلغاء والاسترداد المحفوظة مع سعرك؛ وأي استرداد مستحق يعالجه الفندق أو مقدم الدفع ولا يكتمل بمجرد الإلغاء على الموقع. تواصل مع الفندق للتغييرات التي لا يعرضها الموقع.",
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
