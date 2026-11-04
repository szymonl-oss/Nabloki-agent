# Nabloki: strona + Strateg kampanii

Next.js 16 (App Router), Tailwind CSS 4, Motion, next-intl (PL/EN) i `@anthropic-ai/sdk`.

- `/pl`, `/en`: strona produktu (wklejenie linku w hero od razu uruchamia agenta)
- `/pl/app`: start: link do strony marki + opcjonalny brief
- `/pl/app/<id>`: pokój kampanii: dziennik agenta, „tak rozumiem Twoją markę”, kampanie, twórcy, 👍/👎, pytania i kolejne rundy
- `/pl/app/<id>/outreach`: Negocjator i Producent: ramy, okno weta, „Do Twojej decyzji”, rozmowy z twórcami, postęp produkcji, wyłącznik

## Uruchomienie lokalne

Potrzebujesz Node.js 22 (LTS) z nodejs.org i Gita z git-scm.com (`node -v` pokazuje `v22…`). Każdą komendę wpisz osobno.

```bash
git clone https://github.com/szymonl-oss/nabloki-agent.git
```

```bash
cd nabloki-agent/web
```

```bash
npm install
```

Plik ustawień zostaje tylko na Twoim komputerze (git go pomija). Windows PowerShell:

```bash
Copy-Item .env.example .env.local
```

Mac lub Linux:

```bash
cp .env.example .env.local
```

W `.env.local` uzupełnij:

- `ADMIN_EMAIL=` Twój e-mail: na ten adres założysz pierwsze konto bez zaproszenia.
- `NABLOKI_SECRET_KEY=` dowolny ciąg co najmniej 16 losowych znaków (szyfruje hasła do skrzynek i kopie danych; nie zmieniaj go później).
- `ANTHROPIC_API_KEY` zostaw pusty, a działa **wersja pokazowa**: fikcyjna marka i twórcy, którzy sami odpowiadają.
- Opcjonalnie `NABLOKI_DEMO_DAY_MS=4000` i `NABLOKI_DEMO_HOUR_MS=300`: w wersji pokazowej doba trwa 4 sekundy, więc całą ścieżkę (rozmowy, umowa, film, wyniki) zobaczysz w kilka minut.

```bash
npm run dev
```

Otwórz `http://localhost:3000/pl/register` i załóż konto na adres z `ADMIN_EMAIL`. To konto agencji: dodaj klienta (nazwa i strona), opisz kampanię w czacie i klikaj odpowiedzi.

- Zatrzymanie: `Ctrl+C`. Dane są w folderze `web/.data`; usunięcie go czyści wszystko.
- Prawdziwa AI: wpisz `ANTHROPIC_API_KEY` (console.anthropic.com) i limit `NABLOKI_AI_BUDGET_USD=20` w `.env.local`, potem zrestartuj `npm run dev`. Klucz trzymaj tylko w tym pliku.
- Konto marki (zamiast agencji) wymaga otwartej rejestracji `NABLOKI_OPEN_SIGNUP=1` i skrzynki `SMTP_*` do maili z potwierdzeniem.
- Jak na serwerze: `npm run build`, potem `npm run start`.
- Lokalnie nie zadziałają powiadomienia na telefon (wymagają https), logowanie skrzynek przez Google i Microsoft (wymaga ich aplikacji) i płatności Stripe (na pilotaż niepotrzebne).

Pełna lista ustawień z opisami: `web/.env.example`. Uruchomienie z prawdziwymi firmami: `web/docs/pilotaz.md`.

## Konta i logowanie

Aplikacja (`/pl/app/...`) wymaga zalogowania. Rejestracja jest **tylko z zaproszenia**:

1. W `.env.local` ustaw `ADMIN_EMAIL=twoj@adres.pl` i zrestartuj serwer.
2. Wejdź na `/pl/register` i załóż konto na ten adres. Kod zaproszenia nie jest potrzebny, a konto dostaje rolę admina.
3. W aplikacji kliknij „Zaproszenia”, utwórz link (opcjonalnie przypisany do adresu e-mail) i wyślij go osobie z waitlisty. Mailem wyślesz go jednym kliknięciem, jeśli masz skonfigurowane SMTP.

Hasła są hashowane (scrypt), sesja trwa 30 dni (ciasteczko `httpOnly`), a logowanie ma limit prób. Reset hasła działa mailem, jeśli jest skonfigurowane SMTP. Każda osoba widzi tylko swoje kampanie, admin widzi wszystkie. Na produkcji ustaw `NEXT_PUBLIC_SITE_URL` na adres `https://…`, wtedy ciasteczko dostaje flagę `Secure`.

## Prawdziwy agent

1. Skopiuj `.env.example` jako `.env.local` (`Copy-Item .env.example .env.local`).
2. Wpisz `ANTHROPIC_API_KEY` (klucz z console.anthropic.com).
3. Opcjonalnie `YOUTUBE_API_KEY` (YouTube Data API v3 w Google Cloud): wtedy liczby z YouTube są weryfikowane, a kanały, których API nie zna, odpadają.
4. Zrestartuj `npm run dev`.

## Negocjator (etap 2)

W pokoju kampanii wybierz kampanie (w czacie albo w „Podglądzie”) i kliknij „Zacznij z najlepszymi twórcami”. Ustal ramy (oferta, maksymalne stawki, limit maili, okno weta, ile agent może sam) i uruchom. Agent:

1. szuka publicznego e-maila twórcy (tylko opublikowanego, ze źródłem; bez zgadywania). Bez e-maila przygotowuje wiadomość do wysłania ręcznie (DM),
2. pisze pierwszy mail z nawiązaniem do posta, ze stopką RODO i opcją „STOP”,
3. wysyła po oknie weta albo po Twojej akceptacji, pilnując dziennego limitu,
4. czyta odpowiedzi (IMAP), odpowiada, negocjuje w widełkach, a stawki powyżej limitu i nietypowe warunki eskaluje do Ciebie z rekomendacją,
5. robi 2 follow-upy, szanuje wypis i zamyka rozmowy bez odpowiedzi.

W trybie demo twórcy odpowiadają automatycznie, a doba trwa ok. 20 sekund.

**Prawdziwa skrzynka:** w `.env.local` ustaw `SMTP_HOST`, `SMTP_USER` i `SMTP_PASS`. Dla Gmaila to `smtp.gmail.com` i hasło aplikacji (Konto Google → Bezpieczeństwo → Hasła aplikacji). Najlepiej użyć osobnego adresu, np. `collabs@twojamarka.pl`, z ustawionymi SPF/DKIM/DMARC.

**Praca w tle:** `npm run start` (lub `npm run dev`) uruchamia agenta co 15 s także wtedy, gdy strona jest zamknięta. Na Vercelu ustaw `CRON_SECRET`. Na planie Hobby `vercel.json` uruchamia agenta raz dziennie. Częściej zrobi to zewnętrzny zegar (np. cron-job.org) wywołujący co 5 minut `GET /api/outreach/cron` z nagłówkiem `Authorization: Bearer <CRON_SECRET>` albo plan Pro z `*/5 * * * *` w `vercel.json`.

## Producent (etap 3)

Gdy rozmowa kończy się statusem „Dogadane”, agent sam:

1. tworzy kod rabatowy (w Shopify albo lokalnie) i prosi twórcę o adres i datę publikacji,
2. zakłada szkic zamówienia z rabatem 100% w Shopify (`SHOPIFY_*` i ID wariantów w ramach). Bez Shopify dostajesz zadanie „Wyślij produkt”,
3. przygotowuje umowę z szablonu (do edycji w ramach). **Umowę zawsze zatwierdza człowiek.** Twórca akceptuje ją odpowiedzią „AKCEPTUJĘ”,
4. wysyła brief z kodem i terminami, przypomina dzień przed terminem szkicu,
5. sprawdza szkic: oznaczenie reklamy, kod i obowiązkowe wzmianki sprawdza kod, a zgodność z briefem ocenia Claude. Szkic bez oznaczenia reklamy nigdy nie zostanie zatwierdzony. Po 2 rundach poprawek decydujesz Ty,
6. odnotowuje link do publikacji.

Wszystko, czego agent nie może zrobić sam, trafia do „Do Twojej decyzji”.

## Analityk wyników i Opiekun relacji (etap 4)

Po publikacji agent:

1. prosi o fakturę (jeśli jest honorarium). **Płatność zawsze zatwierdza człowiek** („Oznacz jako zapłacone”),
2. zbiera wyniki po 1, 7 i 30 dniach: wyświetlenia z YouTube API, sprzedaż i przychód z kodu rabatowego w Shopify,
3. jeśli API nie widzi posta (Instagram, TikTok), w 7. dniu prosi twórcę o statystyki i odczytuje liczby z odpowiedzi („48,2 tys.”, „48.2K”),
4. ocenia współpracę (zwrot, koszt zasięgu, poprawki, terminowość) jako: ambasador / jednorazowo / nie wracamy. Ambasadorom przygotowuje propozycję stałej współpracy, która **zawsze czeka na Twoją akceptację**,
5. na stronie `/pl/app/<id>/results` pokazuje koszt, wyświetlenia, zamówienia, przychód, CPM, CPA i ROAS. Liczy je kod, a Claude pisze tylko krótkie podsumowanie.

## Czuwanie bez otwierania aplikacji

- **Powiadomienia:** gdy coś czeka na Twoją decyzję (eskalacja, wiadomość do akceptacji, umowa, faktura, kryzys w komentarzach), agent wysyła jedno zbiorcze powiadomienie z linkiem. Ustaw `SLACK_WEBHOOK_URL` i/lub `NOTIFY_EMAIL`.
- **Pamięć marki:** kolejne kampanie dla tej samej strony korzystają z wyników poprzednich. Strateg proponuje sprawdzonych ambasadorów, pomija „nie wracamy”, a osoby, które się wypisały, nigdy nie dostaną kolejnej wiadomości od tej marki.
- **Komentarze:** pod filmami na YouTube agent ocenia nastroje, zbiera pytania o produkt i zgłasza możliwy kryzys. Instagram i TikTok nie udostępniają komentarzy przez publiczne API.

## Koszty

Jedna pełna analiza (marka + 4 kampanie + twórcy) trwa zwykle kilka minut i korzysta z web search Claude'a. Koszt zależy od długości researchu, a limit analiz na konto dziennie ustawisz w `RUNS_PER_DAY`.

## Testy

```
npm test
```

```
npm run lint
```

## Gdzie co jest

| Ścieżka | Co tam jest |
|---|---|
| `lib/agent/` | Silnik agenta: schematy, kroki Claude'a, weryfikacja twórców, rundy, tryb demo (opis w `../PLAN.md`) |
| `lib/store.ts`, `lib/db.ts`, `lib/kv.ts` | Zapis kampanii, kont, sesji i waitlisty: Postgres albo `.data/` |
| `lib/auth/` | Konta, hasła, sesje, zaproszenia, reset hasła, dostęp do kampanii |
| `app/api/runs/` | API agenta |
| `lib/outreach/` | Negocjator: reguły (limity, autonomia, RODO, wypisy), pętla, skrzynka SMTP/IMAP, prompty |
| `lib/production/` | Producent: reguły treści, umowa, Shopify, pętla od „dogadane” do „opublikowane” |
| `lib/results/` | Analityk: punkty kontrolne wyników, faktury, ocena współpracy, raport |
| `components/outreach/` | Interfejs Negocjatora i Producenta |
| `components/results/` | Strona wyników |
| `components/app/` | Pokój kampanii |
| `components/sections/` | Sekcje strony produktu |
| `messages/pl.json`, `messages/en.json` | Całe copy strony i aplikacji |
| `lib/pricing.ts` | Ceny planów (placeholdery, `TODO`) |

## Przed startem publicznym

- Prawdziwe ceny w `lib/pricing.ts`, polityka prywatności i kontakt w stopce (`TODO`).
- Produkcja: `DATABASE_URL` (np. Neon/Supabase), `NEXT_PUBLIC_SITE_URL` (https), `ADMIN_EMAIL`. Na Vercelu długie analizy wymagają planu z `maxDuration` 300 s.

## Zrzuty ekranu na stronie głównej

Strona główna pokazuje prawdziwe ekrany aplikacji (`public/screens/<wersja>/pl/` i `.../en/`), zrobione na danych demo. Po większych zmianach w wyglądzie aplikacji odśwież je:

1. Wypełnij pusty folder danymi demo (po polsku i po angielsku):
   ```bash
   NABLOKI_DATA_DIR=/tmp/screens NABLOKI_DEMO=1 NABLOKI_DEMO_DELAY_MS=0 NABLOKI_DEMO_DAY_MS=400 NABLOKI_DEMO_HOUR_MS=20 ADMIN_EMAIL=ola@studiofala.pl,ola@studiofala.com NABLOKI_SECRET_KEY=screens-only-secret NABLOKI_BACKGROUND=0 npx tsx scripts/seed-screens.ts pl
   ```
   (to samo z `en`). Skrypt wypisze `runId` i `shareToken`.
2. Uruchom aplikację na tym folderze (`npm run build && NABLOKI_DATA_DIR=/tmp/screens NABLOKI_DEMO=1 npx next start -p 3300`) i zrób zrzuty:
   ```bash
   node scripts/capture-screens.cjs http://127.0.0.1:3300 pl <runId> <shareToken> ola@studiofala.pl /tmp/screens/pl
   ```
3. Zapisz je jako WebP w nowym folderze `public/screens/<numer+1>/<język>/` (hero 2400×1500, today 2560×1600, kroki 1600×1200) i podbij `SCREENS_VERSION` w `components/ui/ProductShot.tsx`. Nowy adres sprawia, że nikomu nie wyświetlą się stare obrazki z pamięci przeglądarki.
