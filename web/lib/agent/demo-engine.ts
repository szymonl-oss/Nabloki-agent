// Demo engine: a fictional brand and fictional creators (example.com links), so the
// whole flow can be clicked through without an API key. Never presented as real data.
import type { Emit, Engine, Locale } from "./engine";
import type { BrandProfile, CampaignDraft, CreatorDraft, Platform, QuestionsResult } from "./schemas";

const delay = () => Number(process.env.NABLOKI_DEMO_DELAY_MS || 450);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function step(emit: Emit, events: Parameters<Emit>[0][]) {
  for (const e of events) {
    await sleep(delay());
    await emit(e);
  }
}

const t = (locale: Locale, pl: string, en: string) => (locale === "pl" ? pl : en);

/**
 * The demo is one skincare brand; a restaurant, an app or an event in the link or the brief
 * turns it into that kind of business, so every path (visit, access, invitation) can be tried.
 */
function demoBusiness(b: BrandProfile, hint: string, locale: Locale): BrandProfile {
  const h = hint.toLowerCase();
  if (/restaur|bistro|kawiarn|cafe|salon|hotel|klinik|clinic|gabinet|spa\b|siłowni|gym/.test(h))
    return { ...b, name: "Trattoria Demo", businessType: "local_service", category: t(locale, "Restauracja", "Restaurant"), products: [t(locale, "Kolacja degustacyjna", "Tasting dinner")], summary: t(locale, "Trattoria Demo to fikcyjna restauracja demo: kuchnia włoska w centrum miasta.", "Trattoria Demo is a fictional demo restaurant: Italian food in the city centre.") };
  if (/aplikac|app\b|apps\.|saas|software|program/.test(h))
    return { ...b, name: "Fitly (demo)", businessType: "digital", category: t(locale, "Aplikacja fitness", "Fitness app"), products: [t(locale, "Aplikacja Fitly Premium", "Fitly Premium app")], summary: t(locale, "Fitly to fikcyjna aplikacja demo z planami treningów.", "Fitly is a fictional demo app with workout plans.") };
  if (/suplement|supplement|witamin|vitamin|kolagen|collagen/.test(h))
    return { ...b, name: "Vita Demo", category: t(locale, "Suplementy diety", "Food supplements"), products: [t(locale, "Kolagen w proszku (suplement diety)", "Collagen powder (food supplement)")], summary: t(locale, "Vita Demo to fikcyjna marka demo suplementów diety.", "Vita Demo is a fictional demo food supplement brand."), regulated: ["supplements"] };
  if (/browar|piwo|brewery|beer|craft beer/.test(h))
    return { ...b, name: "Browar Demo", category: t(locale, "Piwo rzemieślnicze", "Craft beer"), products: [t(locale, "Piwo IPA", "IPA beer")], summary: t(locale, "Browar Demo to fikcyjny browar demo.", "Browar Demo is a fictional demo brewery."), audience: { ...b.audience, ageRange: "25-40" }, regulated: ["alcohol"] };
  if (/e-papieros|vape|vaping|liquid/.test(h))
    return { ...b, name: "Vape Demo", category: t(locale, "E-papierosy", "Vapes"), products: [t(locale, "E-papieros jednorazowy", "Disposable vape")], summary: t(locale, "Vape Demo to fikcyjna marka demo e-papierosów.", "Vape Demo is a fictional demo vape brand."), regulated: ["nicotine"] };
  if (/festiwal|festival|koncert|concert|konferenc|conference|wydarzen|event/.test(h))
    return { ...b, name: "Fest Demo", businessType: "events", category: t(locale, "Festiwal", "Festival"), products: [t(locale, "Bilet na festiwal", "Festival ticket")], summary: t(locale, "Fest Demo to fikcyjny festiwal demo.", "Fest Demo is a fictional demo festival.") };
  return b;
}

function brand(locale: Locale): BrandProfile {
  return {
    name: "Lumi Skin",
    summary: t(
      locale,
      "Lumi Skin to fikcyjna marka demo: wegańskie kosmetyki do cery wrażliwej i naczynkowej, sprzedawane online. Stawia na krótkie składy i codzienną ochronę SPF.",
      "Lumi Skin is a fictional demo brand: vegan skincare for sensitive, redness-prone skin, sold online. It focuses on short ingredient lists and everyday SPF.",
    ),
    products: [t(locale, "Krem SPF 50 do cery naczynkowej", "SPF 50 cream for redness-prone skin"), t(locale, "Serum łagodzące", "Soothing serum"), t(locale, "Żel do mycia twarzy", "Gentle face wash")],
    category: t(locale, "Pielęgnacja twarzy", "Facial skincare"),
    businessType: "physical_product",
    regulated: [],
    priceSegment: "mid",
    audience: {
      description: t(locale, "Kobiety 25–40, świadome składów, z problemami z cerą wrażliwą", "Women 25-40 who read ingredient lists and deal with sensitive skin"),
      ageRange: "25-40",
      gender: "mostly_women",
      interests: t(locale, "składy kosmetyków;minimalizm;zdrowy styl życia;dermatologia", "ingredient lists;minimalism;healthy lifestyle;dermatology").split(";"),
    },
    usp: t(locale, "krótki skład;testy dermatologiczne;filtr, który nie bieli", "short ingredient list;dermatologically tested;SPF with no white cast").split(";"),
    tone: t(locale, "Rzeczowy, ciepły, bez obietnic cudów", "Matter-of-fact and warm, no miracle claims"),
    aesthetics: t(locale, "Jasne, naturalne światło, beże i biel, minimalizm", "Bright natural light, beige and white, minimal"),
    market: { country: locale === "pl" ? "PL" : "GB", language: locale },
    socials: [
      { platform: "instagram", url: "https://example.com/demo/instagram/lumiskin" },
      { platform: "tiktok", url: "https://example.com/demo/tiktok/lumiskin" },
    ],
    competitors: [
      { name: "Demo Derm", url: null, notes: t(locale, "Mocno w TikToku, współprace z dermatologami", "Strong on TikTok, works with dermatologists") },
      { name: "Calma Lab", url: null, notes: t(locale, "Premium, kampanie z makro-influencerkami", "Premium, campaigns with macro creators") },
    ],
    avoid: t(locale, "obietnice leczenia;filtry upiększające na wideo", "medical claims;beauty filters on video").split(";"),
  };
}

function campaignPool(locale: Locale): CampaignDraft[] {
  const cur = locale === "pl" ? "PLN" : "GBP";
  const k = locale === "pl" ? 1 : 0.2;
  const budget = (s: number, m: number, l: number) => ({ currency: cur, small: Math.round(s * k), medium: Math.round(m * k), large: Math.round(l * k) });
  return [
    {
      name: t(locale, "Filtr to nie wakacje", "SPF isn't just for summer"),
      label: "safe",
      insight: t(locale, "Większość osób sięga po SPF tylko latem, a cera naczynkowa reaguje na słońce cały rok.", "Most people only use SPF in summer, but redness-prone skin reacts to sun all year."),
      mechanic: t(locale, "30-dniowe wyzwanie: krem codziennie, także jesienią, z cotygodniowym check-inem efektów.", "A 30-day challenge: SPF every day, even in autumn, with a weekly progress check-in."),
      platforms: ["tiktok", "instagram", "youtube"],
      formats: t(locale, "Rolki z poranną rutyną;Stories z check-inem;Test porównawczy na YouTube", "Morning routine reels;Check-in stories;YouTube comparison test").split(";"),
      creatorProfile: t(locale, "Twórczynie skincare z cerą wrażliwą, które pokazują twarz bez filtrów", "Skincare creators with sensitive skin who show their face without filters"),
      creatorTiers: ["micro", "mid"],
      hooks: t(locale, "Nie uwierzysz, co słońce w listopadzie robi z moją cerą;Przez 30 dni nakładałam SPF codziennie. Oto efekt;Dermatolog powiedział mi jedną rzecz o filtrach…", "You won't believe what November sun does to my skin;I wore SPF every day for 30 days. Here's what happened;My dermatologist told me one thing about SPF…").split(";"),
      scriptOutline: t(locale, "Hook o problemie → pokazanie cery bez makijażu → nałożenie kremu (brak bielenia) → zapowiedź check-inu → kod rabatowy.", "Problem hook → bare skin → applying the cream (no white cast) → check-in teaser → discount code."),
      kpis: t(locale, "Sprzedaż z kodów;Koszt pozyskania klienta < 45 zł;Zapisy do wyzwania", "Sales from codes;Customer acquisition cost < £9;Challenge sign-ups").split(";"),
      budget: budget(12000, 25000, 45000),
      timeline: t(locale, "6 tygodni: 1 tydz. przygotowań, 4 tyg. wyzwania, 1 tydz. podsumowania", "6 weeks: 1 week prep, 4 weeks of challenge, 1 week wrap-up"),
      rationale: t(locale, "Łączy edukację z regularnym kontaktem z marką, a format check-inów naturalnie generuje kilka publikacji na twórcę.", "Combines education with regular brand contact; check-ins naturally create several posts per creator."),
    },
    {
      name: t(locale, "Skład pod lupą", "Ingredients under the microscope"),
      label: "bold",
      insight: t(locale, "Odbiorczynie nie ufają reklamom, ale ufają twórcom, którzy rozkładają składy na czynniki pierwsze.", "The audience doesn't trust ads, but trusts creators who break ingredient lists down."),
      mechanic: t(locale, "Twórcy dostają produkt bez briefu sprzedażowego i robią szczerą analizę składu, także z minusami.", "Creators get the product with no sales brief and do an honest ingredient review, downsides included."),
      platforms: ["youtube", "tiktok", "x"],
      formats: t(locale, "Analiza składu na YouTube;Krótkie „green flag / red flag”;Wątek na X", "YouTube ingredient breakdown;Short green flag / red flag videos;X thread").split(";"),
      creatorProfile: t(locale, "Kosmetolodzy, chemicy kosmetyczni, twórcy edukacyjni", "Cosmetologists, cosmetic chemists, educational creators"),
      creatorTiers: ["micro", "mid", "macro"],
      hooks: t(locale, "Przeczytałam skład tego kremu i jedna rzecz mnie zaskoczyła;Green flags i red flags w nowym filtrze;Marka dała mi pełną wolność. Mówię, co myślę", "I read this cream's ingredients and one thing surprised me;Green flags and red flags in a new SPF;The brand gave me full freedom. Here's what I think").split(";"),
      scriptOutline: t(locale, "Zapowiedź szczerości → składnik po składniku → plusy i minusy → dla kogo tak, dla kogo nie.", "Honesty promise → ingredient by ingredient → pros and cons → who it's for and who it isn't."),
      kpis: t(locale, "Zasięg wśród świadomych konsumentek;Zapisane posty;Ruch na stronie produktu", "Reach among informed shoppers;Saves;Product page traffic").split(";"),
      budget: budget(15000, 30000, 60000),
      timeline: t(locale, "4 tygodnie", "4 weeks"),
      rationale: t(locale, "Wiarygodność ekspertów buduje zaufanie, którego nie da się kupić reklamą.", "Expert credibility builds trust that ads can't buy."),
    },
    {
      name: t(locale, "Rutyna za 3 kroki", "The 3-step routine"),
      label: "sales",
      insight: t(locale, "Zabiegane osoby chcą prostej rutyny, a nie 10 kosmetyków.", "Busy people want a simple routine, not ten products."),
      mechanic: t(locale, "Twórcy pokazują swoją 3-krokową rutynę z zestawem Lumi i własnym kodem na zestaw.", "Creators show their 3-step routine with the Lumi set and their own code for it."),
      platforms: ["instagram", "tiktok", "facebook"],
      formats: t(locale, "Rolki „get ready with me”;Karuzela przed/po;Post na Facebooku w grupach urodowych", "Get-ready-with-me reels;Before/after carousel;Facebook beauty group post").split(";"),
      creatorProfile: t(locale, "Mamy, osoby pracujące, lifestyle z naciskiem na prostotę", "Parents, working professionals, lifestyle creators who keep things simple"),
      creatorTiers: ["nano", "micro"],
      hooks: t(locale, "Moja pielęgnacja zajmuje 3 minuty;Wyrzuciłam 7 kosmetyków, zostały 3;Rutyna dla zabieganych", "My skincare takes 3 minutes;I threw out 7 products and kept 3;A routine for busy people").split(";"),
      scriptOutline: t(locale, "Chaos na półce → 3 kroki → efekt → kod na zestaw.", "Messy shelf → 3 steps → result → code for the set."),
      kpis: t(locale, "Sprzedaż zestawów;Konwersja z kodów;Koszt pozyskania klienta", "Set sales;Code conversion;Customer acquisition cost").split(";"),
      budget: budget(8000, 16000, 30000),
      timeline: t(locale, "3 tygodnie", "3 weeks"),
      rationale: t(locale, "Wielu mikrotwórców z kodami daje przewidywalną sprzedaż przy niskim koszcie.", "Many micro creators with codes deliver predictable sales at a low cost."),
    },
    {
      name: t(locale, "Dermatolog odpowiada", "Ask the dermatologist"),
      label: "safe",
      insight: t(locale, "Pytania o cerę naczynkową wracają w komentarzach jak bumerang.", "Questions about redness-prone skin keep coming back in comments."),
      mechanic: t(locale, "Seria live’ów i krótkich Q&A, w których dermatolog odpowiada na pytania widzów.", "A series of lives and short Q&As where a dermatologist answers viewers' questions."),
      platforms: ["instagram", "youtube"],
      formats: t(locale, "Live na Instagramie;Shorts z odpowiedziami", "Instagram live;Answer shorts").split(";"),
      creatorProfile: t(locale, "Lekarze dermatolodzy i kosmetolodzy obecni w social mediach", "Dermatologists and cosmetologists active on social media"),
      creatorTiers: ["micro", "mid"],
      hooks: t(locale, "Najczęstszy błąd przy cerze naczynkowej;Czy SPF zimą ma sens?;Odpowiadam na Wasze pytania", "The most common mistake with redness-prone skin;Does SPF make sense in winter?;Answering your questions").split(";"),
      scriptOutline: t(locale, "Pytanie widza → odpowiedź eksperta → wskazówka produktowa bez obietnic leczenia.", "Viewer question → expert answer → product tip with no medical claims."),
      kpis: t(locale, "Zaangażowanie;Pytania w komentarzach;Wzrost obserwacji marki", "Engagement;Questions in comments;Brand follower growth").split(";"),
      budget: budget(10000, 20000, 35000),
      timeline: t(locale, "8 tygodni, 1 live tygodniowo", "8 weeks, one live per week"),
      rationale: t(locale, "Autorytet eksperta wzmacnia pozycjonowanie marki w kategorii.", "Expert authority strengthens the brand's position in the category."),
    },
    {
      name: t(locale, "Twoja cera, Twoja historia", "Your skin, your story"),
      label: "bold",
      insight: t(locale, "Osoby z cerą naczynkową czują się niewidoczne w reklamach z idealną skórą.", "People with redness-prone skin feel invisible in ads full of perfect skin."),
      mechanic: t(locale, "Twórcy opowiadają osobistą historię swojej cery i zapraszają widzów do dzielenia się swoją.", "Creators tell the personal story of their skin and invite viewers to share theirs."),
      platforms: ["tiktok", "instagram"],
      formats: t(locale, "Storytime;Duety z historiami widzów", "Storytime videos;Duets with viewer stories").split(";"),
      creatorProfile: t(locale, "Twórcy body positive i skin positive", "Body-positive and skin-positive creators"),
      creatorTiers: ["micro", "mid"],
      hooks: t(locale, "Przez lata ukrywałam zaczerwienienia;To moja cera bez filtra;Opowiem Wam, jak przestałam się wstydzić", "For years I hid my redness;This is my skin with no filter;How I stopped being ashamed").split(";"),
      scriptOutline: t(locale, "Osobista historia → moment zmiany → rutyna z Lumi → zaproszenie do dzielenia się.", "Personal story → turning point → routine with Lumi → invitation to share."),
      kpis: t(locale, "Udostępnienia;Treści od użytkowników;Sentyment", "Shares;User-generated content;Sentiment").split(";"),
      budget: budget(14000, 28000, 50000),
      timeline: t(locale, "5 tygodni", "5 weeks"),
      rationale: t(locale, "Emocjonalna kampania wyróżnia markę na tle produktowych reklam konkurencji.", "An emotional campaign sets the brand apart from competitors' product ads."),
    },
  ];
}

type PoolCreator = { name: string; niche: [string, string]; tier: CreatorDraft["tier"]; platforms: Platform[]; followers: number };

const HANDLE_SUFFIXES = ["", " Daily", " Studio", " Lab", " Vlog", " Talks", " Home", " Club", " Notes", " Life", " Corner", " Story"];
const FIRST_NAMES = ["Ola", "Kasia", "Marta", "Ewa", "Zuza", "Basia", "Marek", "Natalia", "Pola", "Bartek", "Roksana", "Gosia", "Wiki", "Lena", "Ania", "Dorota", "Ela", "Sara", "Weronika", "Tomek"];

const NICHES: { label: string; niche: [string, string]; platforms: Platform[] }[] = [
  { label: "Skincare", niche: ["pielęgnacja cery wrażliwej", "sensitive skin care"], platforms: ["tiktok", "instagram"] },
  { label: "Składniki", niche: ["edukacja o składach", "ingredient education"], platforms: ["youtube", "instagram"] },
  { label: "Minimal", niche: ["minimalizm i rutyny", "minimalism and routines"], platforms: ["instagram"] },
  { label: "Derm", niche: ["dermatologia", "dermatology"], platforms: ["youtube", "tiktok", "x"] },
  { label: "GRWM", niche: ["get ready with me", "get ready with me"], platforms: ["tiktok"] },
  { label: "Mama", niche: ["lifestyle rodzinny", "family lifestyle"], platforms: ["instagram", "facebook"] },
  { label: "Recenzje", niche: ["szczere recenzje", "honest reviews"], platforms: ["youtube", "facebook"] },
  { label: "Wellness", niche: ["wellness", "wellness"], platforms: ["instagram", "youtube"] },
];

const TIERS: { tier: CreatorDraft["tier"]; followers: number }[] = [
  { tier: "micro", followers: 42000 },
  { tier: "nano", followers: 7800 },
  { tier: "mid", followers: 158000 },
  { tier: "micro", followers: 26000 },
  { tier: "macro", followers: 620000 },
];

/** The demo's other businesses get creators from their own world, so the walkthrough looks real. */
const THEMED: Record<string, typeof NICHES> = {
  "Trattoria Demo": [
    { label: "Foodie", niche: ["jedzenie na mieście", "eating out"], platforms: ["tiktok", "instagram"] },
    { label: "Kuchnia", niche: ["kuchnia włoska", "Italian cooking"], platforms: ["youtube", "instagram"] },
    { label: "Miasto", niche: ["co robić w mieście", "things to do in town"], platforms: ["instagram", "facebook"] },
    { label: "Smaki", niche: ["recenzje restauracji", "restaurant reviews"], platforms: ["youtube", "tiktok"] },
  ],
  "Fitly (demo)": [
    { label: "Fit", niche: ["treningi w domu", "home workouts"], platforms: ["tiktok", "instagram"] },
    { label: "Bieganie", niche: ["bieganie", "running"], platforms: ["youtube", "instagram"] },
    { label: "Zdrowie", niche: ["zdrowe nawyki", "healthy habits"], platforms: ["instagram", "youtube"] },
    { label: "Tech", niche: ["aplikacje i gadżety", "apps and gadgets"], platforms: ["youtube", "x"] },
  ],
  "Fest Demo": [
    { label: "Muzyka", niche: ["muzyka na żywo", "live music"], platforms: ["tiktok", "instagram"] },
    { label: "Wieczory", niche: ["wyjścia i wydarzenia", "nights out and events"], platforms: ["instagram", "facebook"] },
    { label: "Vlog", niche: ["vlogi z podróży", "travel vlogs"], platforms: ["youtube", "tiktok"] },
  ],
  "Browar Demo": [
    { label: "Piwo", niche: ["piwo rzemieślnicze", "craft beer"], platforms: ["youtube", "instagram"] },
    { label: "Grill", niche: ["grill i jedzenie", "barbecue and food"], platforms: ["tiktok", "instagram"] },
  ],
};

// 240 clearly fictional creators per world, enough for many chat-driven rounds without repeats.
const pools = new Map<string, PoolCreator[]>();
function creatorPoolFor(brandName: string): PoolCreator[] {
  const niches = THEMED[brandName] ?? NICHES;
  const key = THEMED[brandName] ? brandName : "";
  if (!pools.has(key))
    pools.set(
      key,
      Array.from({ length: 240 }, (_, i) => {
        const n = niches[i % niches.length];
        const tier = TIERS[i % TIERS.length];
        return {
          // Natural-looking names, still unique (first name × round of suffixes); the run is marked "demo" elsewhere.
          name: `${FIRST_NAMES[i % FIRST_NAMES.length]} ${n.label}${HANDLE_SUFFIXES[Math.floor(i / FIRST_NAMES.length) % HANDLE_SUFFIXES.length]}`,
          niche: n.niche,
          tier: tier.tier,
          platforms: n.platforms,
          followers: tier.followers + ((i * 1371) % 9000),
        };
      }),
    );
  return pools.get(key)!;
}

function creatorDraft(locale: Locale, c: PoolCreator, campaign: CampaignDraft, i: number): CreatorDraft {
  const slug = c.name
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(demo\)/, "")
    .trim()
    .replace(/[^a-z0-9]+/g, "-");
  const rate = { nano: [300, 800], micro: [1200, 3500], mid: [4000, 9000], macro: [15000, 35000] }[c.tier];
  const k = locale === "pl" ? 1 : 0.2;
  return {
    name: c.name,
    profiles: c.platforms.map((p, j) => ({
      platform: p,
      url: `https://example.com/demo/${p}/${slug}`,
      handle: `@${slug}`,
      followers: Math.round(c.followers * (j === 0 ? 1 : 0.45)),
      avgViews: Math.round(c.followers * (p === "tiktok" ? 0.6 : 0.18)),
    })),
    country: locale === "pl" ? "PL" : "GB",
    language: locale,
    niche: t(locale, c.niche[0], c.niche[1]),
    tier: c.tier,
    evidence: [
      {
        url: `https://example.com/demo/post/${slug}`,
        description: t(locale, `Przykładowy post: ${c.niche[0]}`, `Sample post: ${c.niche[1]}`),
      },
    ],
    whyFit: t(
      locale,
      `Publikuje treści z obszaru „${c.niche[0]}”, które pasują do mechaniki „${campaign.name}”. Odbiorcy pokrywają się z grupą docelową marki.`,
      `Posts about ${c.niche[1]}, which fits the "${campaign.name}" mechanic. The audience overlaps with the brand's target group.`,
    ),
    estimatedRate: { currency: locale === "pl" ? "PLN" : "GBP", min: Math.round(rate[0] * k), max: Math.round(rate[1] * k) },
    risks: i % 4 === 1 ? [t(locale, "Współpracowała z konkurencją 5 miesięcy temu", "Worked with a competitor 5 months ago")] : [],
    fitScore: 92 - ((i * 7) % 25),
  };
}

const usedCampaigns = (existing: { name: string }[], pool: CampaignDraft[]) =>
  pool.filter((c) => !existing.some((e) => e.name === c.name));

export const demoEngine: Engine = {
  async analyzeBrand({ locale, url, brief }, emit) {
    await step(emit, [
      { kind: "fetch", detail: url },
      { kind: "fetch", detail: `${url.replace(/\/$/, "")}/${locale === "pl" ? "produkty" : "products"}` },
      { kind: "search", detail: "Lumi Skin instagram tiktok" },
      { kind: "search", detail: t(locale, "konkurencja kosmetyki cera naczynkowa", "competitors skincare redness-prone skin") },
    ]);
    return demoBusiness(brand(locale), `${url} ${brief ?? ""}`, locale);
  },

  async applyCorrection({ brand: b, correction }) {
    await sleep(delay());
    return { ...b, summary: `${b.summary} ${correction}`.trim() };
  },

  async generateCampaigns(ctx, emit) {
    await step(emit, [
      { kind: "search", detail: t(ctx.locale, "trendy tiktok pielęgnacja 2026", "tiktok skincare trends 2026") },
      { kind: "search", detail: t(ctx.locale, "kampanie influencer SPF", "SPF influencer campaigns") },
    ]);
    const seen = [...ctx.existing, ...ctx.disliked.map((d) => d.item)];
    let pool = usedCampaigns(seen, campaignPool(ctx.locale));
    if (pool.length < ctx.count) pool = campaignPool(ctx.locale); // demo has a finite pool
    return pool.slice(0, ctx.count);
  },

  async findCreators(ctx, emit) {
    // The same name exactly ("Ola Skincare" isn't "Ola Skincare Daily"); URLs never equal a name.
    const excluded = new Set(ctx.exclude.map((e) => e.trim().toLowerCase()));
    const pool = creatorPoolFor(ctx.brand.name).filter((c) => !excluded.has(c.name.toLowerCase()));
    // Campaigns run in parallel, so each one starts in its own slice of the pool.
    const index = Math.max(0, campaignPool(ctx.locale).findIndex((c) => c.name === ctx.campaign.name));
    const offset = Math.min(index * 12, Math.max(0, pool.length - ctx.count));
    const picked = [...pool.slice(offset), ...pool.slice(0, offset)].slice(0, ctx.count);
    await step(emit, [
      { kind: "search", detail: `site:tiktok.com ${ctx.brand.category}` },
      { kind: "search", detail: `site:instagram.com ${ctx.campaign.creatorProfile.slice(0, 40)}` },
      { kind: "youtube", detail: ctx.brand.category },
    ]);
    return picked.map((c, i) => creatorDraft(ctx.locale, c, ctx.campaign, i));
  },

  async generateQuestions(ctx): Promise<QuestionsResult> {
    await sleep(delay() * 2);
    const l = ctx.locale;
    return {
      pattern: t(l, "Odrzucone propozycje opierały się głównie na pielęgnacji i edukacji. Być może szukasz innego kierunku.", "The rejected ideas leaned on skincare education. You may be after a different direction."),
      questions: [
        { question: t(l, "Jaki jest najważniejszy cel tej kampanii: sprzedaż, rozpoznawalność czy wejście w nową grupę?", "What's the main goal of this campaign: sales, awareness or reaching a new group?"), hint: t(l, "np. „sprzedaż zestawów przed świętami”", 'e.g. "sell gift sets before Christmas"'), options: l === "pl" ? ["Sprzedaż", "Rozpoznawalność marki", "Nowa grupa klientów"] : ["Sales", "Brand awareness", "A new customer group"] },
        { question: t(l, "Z jakimi twórcami NIE chcesz się kojarzyć?", "Which creators do you NOT want to be associated with?"), hint: t(l, "np. „bez celebrytów i treści sponsorowanych co drugi post”", 'e.g. "no celebrities, no one with an ad every other post"'), options: l === "pl" ? ["Bez celebrytów", "Bez kont z reklamą co drugi post", "Bez kontrowersji"] : ["No celebrities", "No one with an ad every other post", "No controversy"] },
        { question: t(l, "Jakich twórców szukamy?", "What kind of creators are we after?"), hint: null, options: l === "pl" ? ["Mniejsze konta, bliżej odbiorców", "Eksperci (np. dermatolodzy)", "Lifestyle, szerszy zasięg"] : ["Smaller accounts, closer to their audience", "Experts (e.g. dermatologists)", "Lifestyle, wider reach"] },
        { question: t(l, "Jaki budżet na całą kampanię jest realny?", "What's a realistic budget for the whole campaign?"), hint: t(l, "np. „do 20 tys. zł”", 'e.g. "up to £4k"'), options: l === "pl" ? ["do 5 tys. zł", "5–20 tys. zł", "ponad 20 tys. zł"] : ["up to €1,500", "€1,500–5,000", "over €5,000"] },
      ],
    };
  },
};
