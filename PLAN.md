# Nabloki: AI Influencer Agent, który robi robotę, plus strona produktu

## Context
Większość narzędzi do influencer marketingu to wyszukiwarka twórców plus dashboard. Człowiek dalej sam przegląda profile, pisze maile, pilnuje follow-upów i odpisuje. **Nabloki** to agent, który **przejmuje discovery i outreach** dla marek D2C: sam znajduje i weryfikuje twórców, pisze spersonalizowane wiadomości, wysyła je po akceptacji, robi follow-upy i obsługuje odpowiedzi aż do etapu „zainteresowany, ustalamy warunki”. Wtedy oddaje temat człowiekowi z gotowym podsumowaniem.

**Zasada projektowa: zamiast UI są decyzje.** Agent nie pokazuje wykresów. Wysyła na Slacku krótkie wiadomości z przyciskami *Zatwierdź / Edytuj / Odrzuć*, a raz w tygodniu krótki tekstowy raport. Sukces mierzymy liczbą umówionych współprac.

Produkt będzie sprzedawany jako SaaS, więc w skład projektu wchodzą dwie części:
1. **`agent/`**: silnik w Pythonie. MVP obsługuje jedną markę, ale tabele od początku mają `workspace_id`, żeby potem przejść na multi-tenant bez migracji danych.
2. **`web/`**: strona produktu (landing + waitlista) w estetyce znanej ze stron robionych we Framerze, PL/EN.

Projekt startuje od zera w `/home/user/nabloki/`.

---

# Część 1: Agent (`agent/`)

> Decyzja techniczna: pętla agenta stoi na **Tool Runnerze z oficjalnego `anthropic` SDK** (`client.beta.messages.tool_runner` + `@beta_tool`), a nie na Claude Agent SDK. Agent SDK to harness Claude Code z plikami i bashem, a tu potrzebujemy wyłącznie własnych narzędzi (CRM, Gmail, Slack, dane o twórcach). Tool Runner daje te same hooki do akceptacji. Model: `claude-opus-5-5` z jawnie ustawionym `effort` dla każdego joba i `fallbacks: "default"` na wypadek odmowy (refusal).

## 4 joby + wspólny stan
Agentem jest tylko to, co wymaga osądu. Reszta to zwykły kod, który łatwiej przetestować.

| Job | Harmonogram | Typ | Co robi |
|---|---|---|---|
| `discover` | codziennie | pipeline + wywołania LLM | Pobiera kandydatów, odrzuca słabych twardymi filtrami, Claude ocenia dopasowanie do briefu. Wynik: shortlista z uzasadnieniem na Slacku |
| `outreach` | po discover | LLM ze structured output | Czyta ostatnie posty twórcy i pisze maila z prawdziwym nawiązaniem (cytuje `post_id`). Po akceptacji wysyła przez Gmail |
| `inbox` | co 15 min | **agent z narzędziami** | Klasyfikuje odpowiedzi, sprawdza budżet i historię, pisze odpowiedź, prosi o akceptację lub eskaluje, aktualizuje etap w CRM |
| `followup` + `digest` | codziennie / w poniedziałki | kod + LLM | Follow-upy w dniu 3 i 7. W poniedziałek tekstowy raport na Slacku z liczbami i rekomendacjami |

**Źródła twórców:** (1) klienci ze Shopify, którzy są twórcami, (2) wzmianki i tagi z IG Graph API, (3) lookalike i współprace konkurencji z dostawcy danych (Modash / HypeAuditor / Influencers.club). Oficjalne API IG/TikTok nie pozwalają wyszukiwać twórców, więc dostawca jest niezbędny.

**Weryfikacja:** najpierw twarde filtry w kodzie (kraj odbiorców, ER dla danego tieru, fake followers, aktywność, dedupe 90 dni), potem Claude ocenia dopasowanie do `brand.yaml` i brand safety (wynik 0–100 plus 2 zdania uzasadnienia).

**Poziomy autonomii per akcja:** `draft` → `approve` → `auto`. Start: wszystko na `approve`. Negocjacje stawek zawsze idą do człowieka z rekomendacją kontroferty. Bramka siedzi w narzędziu: `send_email` w trybie `approve` tylko tworzy `PendingAction`, a wysyłkę wykonuje handler przycisku na Slacku. Model nie obejdzie akceptacji promptem.

**Guardrails:** osobna skrzynka i domena z warm-upem, limit dzienny, SPF/DKIM/DMARC; RODO (publiczne maile biznesowe, uzasadniony interes, opt-out honorowany automatycznie, retencja danych); **brak automatyzacji DM na IG/TikTok** (ToS); tryb `DRY_RUN`, w którym zamiast wysyłki powstają szkice w Gmailu; idempotentne joby; dzienne limity kosztów.

```
agent/
  pyproject.toml   brand.yaml
  nabloki/config.py  db.py  llm.py  scheduler.py  slack_app.py
  nabloki/sources/   shopify.py  ig_graph.py  provider.py
  nabloki/tools/     crm, posts, budget, draft_email, send_email (bramka), request_human, schedule_followup
  nabloki/jobs/      discover.py  outreach.py  inbox.py  followup.py  digest.py
  nabloki/prompts/
  evals/             creators_golden.jsonl  replies_golden.jsonl  run_evals.py
  tests/
```

---

# Część 2: Strona produktu (`web/`)

## Stack
Next.js (App Router) + TypeScript + Tailwind CSS + **Framer Motion** (`motion`) do animacji, `next-intl` do PL/EN (trasy `/pl` i `/en`, przełącznik w nawigacji, wykrywanie języka z `Accept-Language`), fonty przez `next/font` (Geist / Inter Tight dla nagłówków). Strona statyczna z jednym route handlerem dla waitlisty, gotowa do deployu na Vercel.

## Język wizualny w stylu Framera
To nie kopia marki ani treści Framera, tylko ten sam klimat:
- Ciemne tło (`#0B0B0C`), jeden mocny akcent (gradient fiolet → koral), subtelny grain i radialne poświaty za hero.
- Bardzo duża, ciasna typografia nagłówków (`clamp(48px, 8vw, 112px)`, tracking −0.04em), krótkie zdania.
- Bento-grid z kartami o zaokrągleniu 24px, cienkie bordery `white/8%`, glassmorphism w nawigacji.
- Ruch: wejścia sekcji przy scrollu (fade + 12px w górę, stagger), sticky „scrollytelling” w sekcji „Jak to działa”, marquee integracji, hover tilt na kartach. Pełne wsparcie `prefers-reduced-motion`.
- Tokeny kolorów i spacingu jako CSS variables w `globals.css` i w `tailwind` theme.

## Sekcje strony
Produkt *nie ma dashboardu*, więc strona pokazuje **pracę agenta**, a nie wykresy.
1. **Nav:** logo Nabloki, linki do sekcji, przełącznik PL/EN, CTA „Dołącz do waitlisty”.
2. **Hero:** „Agent, który robi influencer marketing. Nie kolejny dashboard.” / „The influencer agent that does the work. Not another dashboard.” Obok animowany **feed agenta** (karty pojawiają się po kolei: *Znalazłem 42 twórców → odrzuciłem 31 → 11 maili czeka na Twoją akceptację → [Zatwierdź]*) w stylu wiadomości Slacka.
3. **Pasek integracji (marquee):** Shopify, Gmail, Slack, Instagram, TikTok jako nazwy i proste ikony. Bez fikcyjnych logotypów klientów.
4. **Dashboard vs Agent:** porównanie w dwóch kolumnach („Ty przeglądasz 200 profili” vs „Dostajesz 11 gotowych maili do zatwierdzenia”).
5. **Jak to działa:** sticky scroll przez 4 kroki (Discover → Vet → Outreach → Inbox) z animowanym mockiem każdego etapu.
6. **Bento z funkcjami:** poziomy autonomii, personalizacja z cytatem posta, RODO i opt-out, deliverability, brief marki, poniedziałkowy raport.
7. **Demo maila:** animowany szkic, w którym fragment personalizacji podświetla się i pokazuje źródłowy post.
8. **Cennik:** 3 plany (Starter / Growth / Agency), przełącznik miesięcznie/rocznie, PLN dla PL i EUR dla EN. Kwoty są placeholderami do Twojej decyzji, oznaczonymi w kodzie `TODO`.
9. **FAQ** (accordion): dane, RODO, czy wysyła sam, integracje, czym różni się od Modash/HypeAuditor.
10. **CTA + formularz waitlisty**, potem stopka.

**Uczciwość treści:** żadnych zmyślonych opinii, logotypów klientów ani statystyk typu „+340% ROI”. Liczby w mockach to przykład działania, a nie wyniki klientów.

**Waitlista:** `app/api/waitlist/route.ts` z walidacją `zod` (email, marka, rola, język) i honeypotem antyspamowym. Zapis do tabeli `waitlist` w tym samym Postgresie co agent (w dev do pliku JSON), opcjonalne powiadomienie na Slacka.

```
web/
  package.json  next.config.ts  tailwind.config.ts  middleware.ts (next-intl)
  messages/pl.json  messages/en.json           # całe copy, zero tekstu w komponentach
  app/[locale]/layout.tsx  page.tsx
  app/api/waitlist/route.ts
  components/sections/  Hero, AgentFeed, Integrations, VsDashboard, HowItWorks, Bento, EmailDemo, Pricing, Faq, Cta, Footer
  components/ui/        Button, Card, Badge, LangSwitch, Reveal (wrapper motion + reduced-motion)
  styles/globals.css    # tokeny
```

---

## Kolejność wdrożenia
1. **Strona** (`web/`): wszystkie sekcje, PL/EN, waitlista. Dzięki temu możesz zbierać zapisy, kiedy agent jest jeszcze w budowie.
2. **Agent, tydzień 1:** brief, DB, źródła, `discover` + shortlista na Slacku.
3. **Agent, tydzień 2:** `outreach` + bramka akceptacji + Gmail + `followup`.
4. **Agent, tydzień 3:** `inbox` z narzędziami i eskalacjami.
5. **Agent, tydzień 4:** evale, poziomy autonomii, `digest`.

## Weryfikacja
**Strona**
- `npm run lint`, `npm run build` bez błędów.
- Skrypt Playwright (preinstalowany Chromium) robi screenshoty `/pl` i `/en` przy szerokości 390 px i 1440 px. Sprawdzam brak poziomego scrolla, czytelność, przełącznik języka i działanie animacji. Dodatkowy przebieg z `reducedMotion: 'reduce'`.
- Test formularza: poprawny zapis, odrzucenie złego maila, honeypot.
- Lighthouse (performance / a11y / SEO) ≥ 90; metadane, OG image i `hreflang` dla obu języków.

**Agent**
- `pytest`: filtry, dedupe, bramka (`send_email` w `approve` nigdy nie woła Gmail API), idempotencja.
- `evals/run_evals.py`: zgodność oceny dopasowania z marketerem ≥ 85%, klasyfikacja odpowiedzi ≥ 95%.
- End-to-end w `DRY_RUN` na testowej skrzynce: seed → `discover` → akceptacja na Slacku → szkice w Gmailu → testowa odpowiedź → `inbox` proponuje odpowiedź i zmienia etap.

## Potrzebne od Ciebie
Ceny planów, domena, dostawca danych o twórcach i klucz API, dostęp do Shopify, Gmaila i Slacka, klucz Anthropic API, brief marki do pilota.
