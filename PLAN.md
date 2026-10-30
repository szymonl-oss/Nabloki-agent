# Nabloki: AI Influencer Marketing Agent

**Software dla agencji marketingowych. Agent pracuje, człowiek czuwa.** Agencja prowadzi wielu klientów: opisuje kampanię w czacie, a obok na żywo powstaje plan, który klient akceptuje przez link w barwach agencji. Pod spodem: klient wkleja link do strony marki, a Nabloki samo wymyśla kampanie, znajduje twórców na YouTube, TikToku, Instagramie, Facebooku i X, a w kolejnych etapach dogaduje współpracę, pilnuje realizacji i rozlicza wyniki. Człowiek ustala ramy i decyduje tylko w sytuacjach, które z nich wychodzą.

---

## 1. Zespół: 8 specjalistów

| # | Specjalista | Robi sam | Budzi człowieka, gdy | Status |
|---|---|---|---|---|
| 1 | **Analityk marki** | Czyta stronę klienta (produkty, ceny, „o nas”, opinie), znajduje social media marki, analizuje 3–5 konkurentów i ich współprace, ustala grupę docelową, segment, ton, estetykę i rynek | Raz na starcie: „tak rozumiem Twoją markę”, do korekty jednym zdaniem | ✅ etap 1 |
| 2 | **Strateg kampanii** | 3–5 różnych koncepcji (bezpieczna / odważna / sprzedażowa): insight, mechanika, platformy i formaty, hooki, scenariusz, KPI, budżet S/M/L, harmonogram, uzasadnienie | Żeby wybrać kampanię. Gdy nic nie pasuje, zadaje 3–5 celnych pytań | ✅ etap 1 |
| 3 | **Łowca twórców** | Szuka twórców pod mechanikę każdej kampanii na 5 platformach i łączy profile jednej osoby | Gdy kandydatów jest za mało (propozycja poluzowania kryteriów) | ✅ etap 1 |
| 4 | **Weryfikator** | Odrzuca zmyślone profile i linki spoza platform, weryfikuje YouTube w oficjalnym API, oznacza resztę jako szacunek; docelowo także fake followers i odbiorców | Gdy twórca pasuje, ale ma ryzykowną historię | ✅ etap 1 (podstawowy) |
| 5 | **Negocjator** | Szuka publicznego e-maila, pisze z nawiązaniem do postów, follow-upy, czyta odpowiedzi, negocjuje w widełkach | Stawka poza widełkami, inna waluta, nietypowe warunki, niepewność modelu, błąd wysyłki | ✅ etap 2 |
| 6 | **Producent** | Kod rabatowy, prośba o adres i termin, umowa z szablonu (akceptacja mailowa), zamówienie w Shopify, brief, przypomnienia, kontrola szkiców, link do publikacji | Zatwierdzenie umowy (zawsze), wysyłka ręczna, wątpliwa treść lub 2+ rundy poprawek, niejasna wiadomość, przekroczony termin | ✅ etap 3 |
| 7 | **Analityk wyników** | Zbiera wyniki po 1 / 7 / 30 dniach (YouTube API, sprzedaż z kodu w Shopify, statystyki od twórcy), prosi o fakturę, liczy CPM, CPA i ROAS, pisze podsumowanie | Każda płatność, niejasna wiadomość | ✅ etap 4 |
| 8 | **Opiekun relacji** | Ocenia każdą współpracę (ambasador / jednorazowo / nie wracamy), ambasadorom przygotowuje propozycję stałej współpracy | Wysłanie propozycji (zawsze akceptacja) | ✅ etap 4 |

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
| `lib/guard.ts`, `lib/auth/` | Logowanie i dostęp tylko do własnych kampanii, dzienny limit analiz na konto, walidacja URL |
| `app/api/runs/**` | `POST /api/runs`, `GET /api/runs/[id]`, `PATCH …/feedback`, `POST …/rounds`. Praca w tle przez `after()` |
| `app/[locale]/app/**`, `components/app/**` | Pokój kampanii: start, dziennik agenta, karta marki, kampanie, twórcy, kciuki, pytania |

Model: `claude-opus-5-5`, effort ustawiony per krok (marka: medium, kampanie: high, twórcy: medium).

---

## 5. Etap 2: Negocjator (zbudowany)

**Przepływ:** 👍 twórcy w planie → „Przekaż do Negocjatora” → ramy → agent pracuje w pętli (timer w tle co 15 s, cron albo otwarta strona):

1. **Kontakt:** tylko e-mail opublikowany przez twórcę lub jego management, zawsze ze źródłem. Brak źródła oznacza, że adres jest odrzucany jako zgadnięty. Bez e-maila agent pisze wiadomość do ręcznego wysłania (DM), bo automatyczne DM łamią regulaminy platform.
2. **Pierwszy mail i follow-upy (dzień 3 i 7):** nawiązanie do posta, stopka RODO z miejscem, gdzie znaleziono adres, i opcja „STOP”. Wszystko w kodzie, nie w prompcie.
3. **Okno weta i autonomia:** każdy typ wiadomości (pierwszy mail, follow-up, odpowiedź) ma poziom: czeka na akceptację / okno weta / sam. Weto pierwszego maila oznacza, że ten twórca nie dostanie wiadomości.
4. **Odpowiedzi:** IMAP, wątkowanie po Message-ID, bez zmieniania flag w skrzynce i bez podwójnego przetwarzania. Claude klasyfikuje i pisze odpowiedź, ale o następnym kroku decyduje `decideReply` w kodzie: wypis (także z tekstu „STOP”), odmowa, stawka powyżej limitu lub w innej walucie (eskalacja), zgoda w widełkach (dogadane).
5. **Czuwanie:** panel „Do Twojej decyzji” z rekomendacją agenta i gotową odpowiedzią, okno weta z odliczaniem, dziennik, dzienny limit wysyłek, wyłącznik.

| Plik | Rola |
|---|---|
| `lib/outreach/policy.ts` | Reguły nie do obejścia promptem: autonomia, stopka RODO, wypisy, decyzja po odpowiedzi, follow-upy, limit dzienny |
| `lib/outreach/runner.ts` | Pętla: kontakty → wysyłka → odpowiedzi → follow-upy; `startOutreach`, `tick`, `tickAll` |
| `lib/outreach/engine.ts` | Claude: szukanie kontaktu (web search), szkice, analiza odpowiedzi. Demo: symulowani twórcy |
| `lib/outreach/mailer.ts` | SMTP (nodemailer) i IMAP (imapflow) |
| `lib/outreach/actions.ts` | Akceptuj, zatrzymaj, edytuj, wyślij teraz, rozstrzygnij eskalację, zakończ, pauza |
| `instrumentation.ts`, `app/api/outreach/cron` | Praca w tle: timer na własnym serwerze, cron na serverless |

---

## 6. Etap 3: Producent (zbudowany)

Działa w tym samym cyklu co Negocjator, dla rozmów ze statusem „Dogadane”: kod rabatowy → prośba o adres i datę → zamówienie (Shopify: szkic zamówienia z rabatem 100%; bez Shopify zadanie ręczne) → umowa z szablonu do zatwierdzenia przez człowieka → akceptacja twórcy odpowiedzią „AKCEPTUJĘ” → brief → przypomnienie → recenzja szkicu → link do publikacji.

Kontrola treści: oznaczenie reklamy, kod rabatowy, obowiązkowe wzmianki i zakazane tematy sprawdza kod (`checkContent`). Model nie może zatwierdzić szkicu z brakami (`mergeReview`). Po 2 rundach poprawek decyduje człowiek.

| Plik | Rola |
|---|---|
| `lib/production/policy.ts` | Domyślne ustawienia i szablon umowy, wypełnianie szablonu, rozpoznanie akceptacji, kontrola treści, kody rabatowe |
| `lib/production/runner.ts` | `productionStep` (kolejne kroki) i `productionInbound` (odpowiedzi twórcy w produkcji) |
| `lib/production/engine.ts` | Claude: prośba o dane, brief, analiza odpowiedzi, recenzja treści. Demo: symulowani twórcy |
| `lib/production/shopify.ts` | Admin GraphQL: kody rabatowe i szkice zamówień |

---

## 7. Etap 4: Analityk wyników i Opiekun relacji (zbudowany)

Po publikacji: prośba o fakturę → punkty kontrolne 1 / 7 / 30 dni (YouTube API dla filmów, Shopify: zamówienia i przychód z kodu) → w 7. dniu prośba o statystyki, gdy API nie widzi posta → ocena współpracy → propozycja stałej współpracy dla ambasadorów (zawsze do akceptacji) → raport.

Zasada: **liczby liczy kod** (`buildReport`, `rateCollaboration`, `parseCount`), a Claude tylko je opisuje i nie może ich zmieniać. Płatności i propozycje stałej współpracy zawsze zatwierdza człowiek.

| Plik | Rola |
|---|---|
| `lib/results/policy.ts` | Metryki, ocena współpracy, raport, parsowanie liczb od twórców |
| `lib/results/runner.ts` | `resultsStep` (faktura, punkty kontrolne, statystyki, ocena) i `resultsInbound` (statystyki, faktury) |
| `lib/results/report.ts` | Podsumowanie raportu przez Claude'a na podstawie gotowych liczb |
| `app/[locale]/app/[runId]/results`, `app/api/runs/[id]/report` | Strona i API wyników |

---

## 8. Wersja dla agencji (zbudowana)

| Część | Co robi |
|---|---|
| Agencja i klienci (`lib/workspace`, `lib/auth/access.ts`) | Workspace agencji z zespołem (właściciel, członek), klienci ze stałym briefem i domyślnymi ramami negocjacji. Stare konta i kampanie migrują się same przy logowaniu. |
| Pulpit i strona klienta (`components/agency`) | Klienci w sidebarze, „Do Twojej decyzji” ze wszystkich klientów, duże pole promptu „Nowa kampania”. |
| Czat + podgląd (`lib/chat`, `components/agency/RunWorkspace.tsx`) | Polecenia w czacie (Claude albo słowa kluczowe w demo) wywołują te same funkcje co przyciski. Obok zakładki Plan, Negocjacje, Wyniki i Klient. Umowy, płatności i wysyłka trafiają do czatu jako karty do kliknięcia, a nie jako narzędzia agenta. |
| Link dla klienta (`lib/share`, `/[locale]/share/[token]`) | Token przechowywany jako hash, ważny 30 dni, z możliwością wyłączenia. Strona w barwach i z logo agencji, z 👍/👎 i komentarzami, bez e-maili, notatek i odrzuconych pomysłów. Ceny pokazują się tylko na życzenie. „Uwzględnij uwagi klienta” uruchamia nową rundę. |
| Strona główna | Pod agencje: animacja czatu z podglądem, cennik według liczby klientów (Studio, Agency, Network; ceny jako placeholdery w `lib/pricing.ts`) i FAQ dla agencji. |

---

## 9. Kolejne kroki

| Etap | Zakres | Wartość |
|---|---|---|
| ✅ | Powiadomienia o sprawach „Do Twojej decyzji” (Slack, e-mail) | Czuwanie bez otwierania aplikacji |
| ✅ | Pamięć marki między kampaniami: ambasadorzy, „nie wracamy”, trwałe wypisy | Agent planuje lepiej z każdą kampanią |
| ✅ | Monitoring komentarzy pod filmami YouTube: nastroje, pytania, kryzys | Szybka reakcja na problemy |
| ✅ | Konta: e-mail + hasło, rejestracja z zaproszenia, reset hasła, kampanie przypisane do właściciela, panel zaproszeń | Wczesny dostęp pod kontrolą |
| ✅ | Zespoły (workspace’y agencji), klienci, czat + podgląd, link do akceptacji dla klienta | Software dla agencji |
| Do decyzji | Logowanie przez Google, podpinanie skrzynki przez Google (OAuth), dostawca zweryfikowanych danych o twórcach | Wymaga wyboru dostawcy i kluczy |
| Równolegle | Dostawca zweryfikowanych danych o twórcach, własna domena dla linków klienta, eksport planu (PDF / Docs), ewaluacje jakości (zestawy marek i twórców ocenionych przez marketera) | Jakość i gotowość do sprzedaży |
