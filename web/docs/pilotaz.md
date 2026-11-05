# Pilotaż: jak uruchomić Nabloki z prawdziwymi firmami

Panel właściciela (`/app/admin`, widoczny tylko dla administratora platformy) pokazuje w sekcji „Zdrowie systemu”, co jest już podłączone. Klucze wpisujesz w ustawieniach środowiska serwera, **nigdy na czacie ani w kodzie**. Panel pokazuje tylko, czy ustawienie jest, nigdy jego wartości.

## Wymagane
1. **KIE_API_KEY** i/lub **ANTHROPIC_API_KEY**: klucz AI. Bez żadnego działa tylko wersja pokazowa.
   - kie.ai (kie.ai/api-key) daje te same modele Claude za ok. 40% ceny i idzie pierwsze.
   - Anthropic (console.anthropic.com) to zapas. Gdy kie.ai czegoś nie obsłuży, np. wyszukiwania w sieci, albo ma awarię, agent sam przełącza się na Anthropic.
   - W panelu właściciela, w wierszu „Dostawca AI”, widać, co poszło przez Anthropic.
   - Polecamy oba klucze, z limitami wydatków ustawionymi u obu dostawców.
2. **NABLOKI_SECRET_KEY**: długi, losowy ciąg znaków. Szyfruje hasła do skrzynek, sklepów i kurierów. Nie zmieniaj go później, bo zapisane hasła przestaną działać.
3. **DATABASE_URL**: baza Postgres. Bez niej dane leżą w plikach i znikną przy przenosinach serwera.
4. **NEXT_PUBLIC_SITE_URL**: adres aplikacji, np. `https://app.nabloki.com`. Od niego zależą linki w mailach.
5. **Wysyłka maili**:
   - **wspólna domena Nabloki:** `MANAGED_MAIL_DOMAIN` i `MANAGED_SMTP_HOST` / `_PORT` / `_USER` / `_PASS`, a dla odpowiedzi `MANAGED_INBOUND_SECRET`,
   - **albo jedna skrzynka:** `SMTP_*` i `IMAP_*`.

   Firmy mogą też podłączyć własne skrzynki w „Integracjach”.
6. **CRON_SECRET**: zegar agenta, żeby pracował, gdy nikt nie ma otwartej aplikacji.
   - Na Vercelu Hobby (darmowym) zegar działa raz dziennie, bo tak jest ustawione w `vercel.json`. Gdy aplikacja jest otwarta, agent i tak pracuje na bieżąco.
   - Na pilotaż ustaw darmowy zewnętrzny zegar, np. cron-job.org. Niech co 5 minut wywołuje `https://twoj-adres/api/outreach/cron` z nagłówkiem `Authorization: Bearer <CRON_SECRET>`. Druga opcja to plan Pro na Vercelu: wtedy w `vercel.json` ustaw `*/5 * * * *`.
   - Plan Hobby jest według regulaminu Vercela do użytku niekomercyjnego. Do pracy z prawdziwymi klientami potrzebny jest Pro.

## Warto
- **APIDIRECT_API_KEY** i **YOUTUBE_API_KEY**: prawdziwe liczby twórców zamiast szacunków.
- **VAPID_PUBLIC_KEY** i **VAPID_PRIVATE_KEY**: decyzje na telefonie (powiadomienia z przyciskami). Klucze wygenerujesz poleceniem `npx web-push generate-vapid-keys`; nie są tajne wobec Ciebie, ale prywatny trzymaj tylko w ustawieniach serwera.
- **DEEPGRAM_API_KEY**: agent słyszy, co twórca mówi w filmie. Bez tego sprawdza tylko obraz i opis.
- **NABLOKI_JEV=shadow** (na Vercelu wystarczy samo to; gdzie indziej dodatkowo **AI_GATEWAY_API_KEY** albo **TYPESAFE_API_KEY**): druga kontrola Jev.
  - Na start działa w trybie próbnym: ocenia odpowiedzi twórców obok Claude'a i niczego nie rozstrzyga.
  - Zgodność z Claude'em widać w panelu właściciela, w sekcji „Zdrowie systemu”.
  - Gdy jakiś rodzaj odpowiedzi ma co najmniej 95% zgodności przy co najmniej 30 przykładach, ustaw `NABLOKI_JEV=on`. Wtedy Jev sam rozstrzyga proste odpowiedzi (urlop, „później”, „nie”, wypis) i wstrzymuje wątpliwe maile do Twojej decyzji.
- **ERROR_WEBHOOK_URL**: wiadomość (np. na Slacku), gdy coś przestanie działać.
- **NABLOKI_AI_BUDGET_USD**: domyślny miesięczny limit kosztów AI na firmę. W panelu można go zmienić dla każdej firmy osobno.
- **BACKUP_S3_ENDPOINT**, **BACKUP_S3_BUCKET**, **BACKUP_S3_ACCESS_KEY**, **BACKUP_S3_SECRET_KEY**: codzienna zaszyfrowana kopia danych na Twoim dysku w chmurze (np. Cloudflare R2). Szczegóły w `bezpieczenstwo.md`.
- **STRIPE_SECRET_KEY** i **STRIPE_WEBHOOK_SECRET**: płatności za plany. Na pilotaż niepotrzebne.
- **NABLOKI_MODEL_LIGHT**: tańszy model do prostych zadań. Domyślnie `claude-haiku-5-5`; można ustawić `claude-sonnet-5-5` albo główny model, jeśli jakość prostych zadań będzie za słaba.

## Języki
Na razie aplikacja jest po polsku i po angielsku. Twórcy z innych krajów dostają maile w swoim języku (pisze je agent), a ich panel i strona dla klienta otwierają się po angielsku.

Pozostałe języki (niemiecki, hiszpański, francuski, włoski, portugalski, niderlandzki) są przygotowane i wyłączone. Żeby je włączyć: dopisz je w `i18n/routing.ts` i w `lib/locale.ts`, a resztę tekstów przetłumacz poleceniem `npm run translate` (potrzebny klucz AI, koszt kilka dolarów).

## Przebieg pilotażu
1. Wybierz 2–3 różne firmy: sklep internetowy, restaurację albo salon, agencję.
2. Każdej ustaw w panelu limit kosztów AI, np. 50 USD na miesiąc.
3. Raz w tygodniu zajrzyj do panelu:
   - **Firmy:** ile twórców odpisało, ile współprac, ile minut dziennie zajmują decyzje i jaka jest marża,
   - **Jakość agenta:** jak często ludzie poprawiają teksty i co zgłosili przyciskiem „Zgłoś problem”,
   - **Zdrowie systemu:** ostatnie błędy.
4. Zgłoszenia z kart to lista poprawek na kolejny tydzień.

## Rozmowy sprzedażowe ze strony
Strona główna nie pokazuje cen. Każdy przycisk prowadzi do formularza „Umów rozmowę”: imię, e-mail, firma, kim jest, telefon (opcjonalnie) i pora, która mu pasuje.
- Zgłoszenia widać w panelu właściciela, w sekcji „Prośby o rozmowę”. Trafiają też na Slacka (`SLACK_WEBHOOK_URL`) i mailem na `NOTIFY_EMAIL`, jeśli są ustawione.
- **NEXT_PUBLIC_BOOKING_URL** (opcjonalnie): link do Twojego kalendarza (Cal.com, Calendly). Po wysłaniu formularza osoba od razu wybiera termin, a jej imię i e-mail są już wpisane. Bez tego terminy umawiasz ręcznie.

