# Nabloki: AI Influencer Marketing Agent

**Agent pracuje, człowiek czuwa.** Klient wkleja link do strony marki, a Nabloki samo wymyśla kampanie, znajduje twórców na YouTube, TikToku, Instagramie, Facebooku i X, a w kolejnych etapach dogaduje współpracę, pilnuje realizacji i rozlicza wyniki. Człowiek ustala ramy i decyduje tylko w sytuacjach, które z nich wychodzą.

---

## 1. Zespół: 8 specjalistów

| # | Specjalista | Robi sam | Budzi człowieka, gdy | Status |
|---|---|---|---|---|
| 1 | **Analityk marki** | Czyta stronę klienta (produkty, ceny, „o nas”, opinie), znajduje social media marki, analizuje 3–5 konkurentów i ich współprace, ustala grupę docelową, segment, ton, estetykę i rynek | Raz na starcie: „tak rozumiem Twoją markę”, do korekty jednym zdaniem | ✅ etap 1 |
| 2 | **Strateg kampanii** | 3–5 różnych koncepcji (bezpieczna / odważna / sprzedażowa): insight, mechanika, platformy i formaty, hooki, scenariusz, KPI, budżet S/M/L, harmonogram, uzasadnienie | Żeby wybrać kampanię. Gdy nic nie pasuje, zadaje 3–5 celnych pytań | ✅ etap 1 |
| 3 | **Łowca twórców** | Szuka twórców pod mechanikę każdej kampanii na 5 platformach i łączy profile jednej osoby | Gdy kandydatów jest za mało (propozycja poluzowania kryteriów) | ✅ etap 1 |
| 4 | **Weryfikator** | Odrzuca zmyślone profile i linki spoza platform, weryfikuje YouTube w oficjalnym API, oznacza resztę jako szacunek; docelowo także fake followers i odbiorców | Gdy twórca pasuje, ale ma ryzykowną historię | ✅ etap 1 (podstawowy) |
| 5 | **Negocjator** | Spersonalizowane maile z nawiązaniem do postów, follow-upy, odpowiedzi, negocjacje w widełkach | Stawka poza widełkami, wyłączność, nietypowe warunki, duże konto | ⏳ etap 2 |
| 6 | **Producent** | Umowy z szablonu (e-podpis), produkty z Shopify, kody rabatowe, briefy, przypomnienia, kontrola szkiców | Umowa odbiega od szablonu, paczka utknęła, wątpliwość co do treści | ⏳ etap 3 |
| 7 | **Analityk wyników** | Wykrywa publikacje, zbiera wyniki (24 h / 7 dni / 30 dni), liczy sprzedaż z kodów i ROI, monitoruje komentarze, rozlicza honoraria | Kryzys pod postem, brak publikacji, płatność powyżej progu | ⏳ etap 4 |
| 8 | **Opiekun relacji** | Ocenia współprace, buduje bazę ambasadorów, wraca do „nie teraz”, uczy się, co działa | — | ⏳ etap 4 |

## 2. Jak człowiek czuwa

| Mechanizm | Działanie |
|---|---|
| **Ramy** | Budżet, widełki stawek, limity wysyłek, zasady marki. Blokada w kodzie narzędzi, nie w prompcie |
| **Okno weta** | Rutynowe akcje wykonują się same po X godzinach, chyba że ktoś je zatrzyma |
| **Eskalacje** | Tylko sprawy spoza ram, zawsze z rekomendacją agenta |
| **Poziomy zaufania** | Per akcja: szkic → akceptacja → okno weta → automat |
| **Dziennik decyzji** | Każdy ruch agenta z uzasadnieniem (w etapie 1: dziennik agenta w pokoju kampanii) |
| **Wyłącznik** | Jedno kliknięcie zatrzymuje wszystko |

## 3. Dane o twórcach: uczciwe granice

| Platforma | Oficjalne wyszukiwanie twórców | Jak to robimy |
|---|---|---|
| YouTube | Tak (YouTube Data API) | Wyszukiwanie i weryfikacja liczb w API |
| Instagram, Facebook | Nie (tylko znane konta) | Web search agenta, liczby oznaczone jako szacunek |
| TikTok | Bardzo ograniczone | Web search agenta, liczby oznaczone jako szacunek |
| X | Płatne API | Web search agenta, liczby oznaczone jako szacunek |

Kolejny krok: licencjonowany dostawca danych (Modash / HypeAuditor / Phyllo / Influencers.club) z danymi o odbiorcach. Interfejs `Engine` i `verify.ts` są na to przygotowane.

Bez automatycznych DM na Instagramie i TikToku (regulaminy platform). Podpis umowy i większe płatności zostają przy człowieku do ustawionego progu.

---

## 4. Etap 1: Strateg (zbudowany)

**Przepływ:** URL (+ opcjonalny brief) → analiza marki → 4 koncepcje kampanii → do 10 twórców na kampanię → 👍/👎 → kolejne rundy.

- **„Więcej podobnych do 👍”:** odrzucone elementy trafiają do archiwum, polubione kampanie dostają 5 nowych twórców „podobnych do 👍”, a do planu dochodzą 2 nowe kampanie w kierunku polubionych.
- **„Nic nie pasuje”:** agent znajduje wzorzec w odrzuceniach i zadaje 3–5 pytań. Odpowiedzi stają się briefem, a plan jest przebudowany. Polubione elementy zostają.
- **„Popraw mnie”** na karcie marki: korekta profilu marki i przebudowa planu.
- **Wznów:** run, który się wysypał, wznawia się od kroku, na którym się zatrzymał (każdy krok jest zapisany).

### Architektura (w `web/`, Next.js 16 + TypeScript)

| Plik | Rola |
|---|---|
| `lib/agent/schemas.ts` | Schematy zod: profil marki, kampania, twórca, stan runu |
| `lib/agent/llm.ts` | `runSubmitStep`: tool runner z `@anthropic-ai/sdk`, narzędzia researchu i strict `submit_*` jako wynik, ponowienie przy braku submit, obsługa refusal / max_tokens, `fallbacks: "default"`. `runParseStep`: structured outputs bez narzędzi |
| `lib/agent/claude-engine.ts` | Prompty i narzędzia dla każdego kroku: `web_fetch` i `web_search` (server tools), `youtube_search_channels`, `youtube_channel_stats` |
| `lib/agent/verify.ts` | Weryfikacja w kodzie: domeny platform, deduplikacja, liczby z YouTube API, odrzucanie kanałów, których API nie zna |
| `lib/agent/pipeline.ts` | Stan i rundy: `fillGaps` (marka → brakujące kampanie → brakujący twórcy), `prepareRound`, pytania, wznowienie |
| `lib/agent/demo-engine.ts` | Tryb demo bez klucza API: fikcyjna marka i twórcy z linkami example.com |
| `lib/store.ts` | Zapis runów: Postgres (`DATABASE_URL`) albo pliki `.data/runs/*.json` |
| `lib/guard.ts` | Kod dostępu (`APP_ACCESS_CODE`), dzienny limit runów per IP, walidacja URL |
| `app/api/runs/**` | `POST /api/runs`, `GET /api/runs/[id]`, `PATCH …/feedback`, `POST …/rounds`. Praca w tle przez `after()` |
| `app/[locale]/app/**`, `components/app/**` | Pokój kampanii: start, dziennik agenta, karta marki, kampanie, twórcy, kciuki, pytania |

Model: `claude-opus-5-5`, effort ustawiony per krok (marka: medium, kampanie: high, twórcy: medium).

---

## 5. Kolejne etapy

| Etap | Zakres | Wartość |
|---|---|---|
| **2. Negocjator** | Konta firmowe Gmail/Outlook, outreach z nawiązaniem do postów, follow-upy, klasyfikacja odpowiedzi, negocjacje w widełkach, okno weta i eskalacje (Slack/mail) | Twórcy, którzy powiedzieli „tak”, bez pisania maili |
| **3. Producent** | Szablony umów + e-podpis, Shopify (zamówienia, kody), briefy, przypomnienia, kontrola szkiców (brief, oznaczenie reklamy, zakazane obietnice) | Kampania realizuje się sama |
| **4. Analityk i Opiekun** | Wykrywanie publikacji, wyniki i ROI, monitoring komentarzy, płatności do progu, baza ambasadorów, uczenie się z wyników | Zamknięta pętla: agent wie, co działa |
| Równolegle | Dostawca zweryfikowanych danych o twórcach, konta użytkowników i workspace’y, eksport planu (PDF / Docs), ewaluacje jakości (zestawy marek i twórców ocenionych przez marketera) | Jakość i gotowość do sprzedaży |
