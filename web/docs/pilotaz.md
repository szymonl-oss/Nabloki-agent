# Pilotaż: jak uruchomić Nabloki z prawdziwymi firmami

Panel właściciela (`/app/admin`, widoczny tylko dla administratora platformy) pokazuje w sekcji „Zdrowie systemu”, co jest już podłączone. Klucze wpisujesz w ustawieniach środowiska serwera, **nigdy na czacie ani w kodzie**. Panel pokazuje tylko, czy ustawienie jest, nigdy jego wartości.

## Wymagane
1. **ANTHROPIC_API_KEY**: klucz AI. Bez niego działa tylko wersja pokazowa.
2. **NABLOKI_SECRET_KEY**: długi, losowy ciąg znaków. Szyfruje hasła do skrzynek, sklepów i kurierów. Nie zmieniaj go później, bo zapisane hasła przestaną działać.
3. **DATABASE_URL**: baza Postgres. Bez niej dane leżą w plikach i znikną przy przenosinach serwera.
4. **NEXT_PUBLIC_SITE_URL**: adres aplikacji, np. `https://app.nabloki.com`. Od niego zależą linki w mailach.
5. **Wysyłka maili**:
   - **wspólna domena Nabloki:** `MANAGED_MAIL_DOMAIN` i `MANAGED_SMTP_HOST` / `_PORT` / `_USER` / `_PASS`, a dla odpowiedzi `MANAGED_INBOUND_SECRET`,
   - **albo jedna skrzynka:** `SMTP_*` i `IMAP_*`.

   Firmy mogą też podłączyć własne skrzynki w „Integracjach”.
6. **CRON_SECRET** i wywołanie `/api/cron` co kilka minut, żeby agent pracował, gdy nikt nie ma otwartej aplikacji.

## Warto
- **APIDIRECT_API_KEY** i **YOUTUBE_API_KEY**: prawdziwe liczby twórców zamiast szacunków.
- **VAPID_PUBLIC_KEY** i **VAPID_PRIVATE_KEY**: decyzje na telefonie (powiadomienia z przyciskami). Klucze wygenerujesz poleceniem `npx web-push generate-vapid-keys`; nie są tajne wobec Ciebie, ale prywatny trzymaj tylko w ustawieniach serwera.
- **DEEPGRAM_API_KEY**: agent słyszy, co twórca mówi w filmie. Bez tego sprawdza tylko obraz i opis.
- **ERROR_WEBHOOK_URL**: wiadomość (np. na Slacku), gdy coś przestanie działać.
- **NABLOKI_AI_BUDGET_USD**: domyślny miesięczny limit kosztów AI na firmę. W panelu można go zmienić dla każdej firmy osobno.
- **BACKUP_S3_ENDPOINT**, **BACKUP_S3_BUCKET**, **BACKUP_S3_ACCESS_KEY**, **BACKUP_S3_SECRET_KEY**: codzienna zaszyfrowana kopia danych na Twoim dysku w chmurze (np. Cloudflare R2). Szczegóły w `bezpieczenstwo.md`.
- **STRIPE_SECRET_KEY** i **STRIPE_WEBHOOK_SECRET**: płatności za plany. Na pilotaż niepotrzebne.
- **NABLOKI_MODEL_LIGHT**: tańszy model do prostych zadań. Domyślnie `claude-haiku-5-5`; można ustawić `claude-sonnet-5-5` albo główny model, jeśli jakość prostych zadań będzie za słaba.

## Języki
Strona główna, panel twórcy i strona dla klienta są już w 8 językach. Resztę aplikacji przetłumaczy AI jednym poleceniem, gdy klucz AI będzie ustawiony:

```bash
npm run translate
```

Polecenie tłumaczy tylko to, czego brakuje albo co zmieniło się po angielsku, i pilnuje miejsc na liczby i imiona. Tekst, który nie przejdzie kontroli, zostaje po angielsku i jest wypisany na liście. Koszt: kilka dolarów za wszystkie języki. Agent pisze plany kampanii w języku, w którym ktoś używa aplikacji, a mail z potwierdzeniem konta przychodzi w tym języku.

## Przebieg pilotażu
1. Wybierz 2–3 różne firmy: sklep internetowy, restaurację albo salon, agencję.
2. Każdej ustaw w panelu limit kosztów AI, np. 50 USD na miesiąc.
3. Raz w tygodniu zajrzyj do panelu:
   - **Firmy:** ile twórców odpisało, ile współprac, ile minut dziennie zajmują decyzje i jaka jest marża,
   - **Jakość agenta:** jak często ludzie poprawiają teksty i co zgłosili przyciskiem „Zgłoś problem”,
   - **Zdrowie systemu:** ostatnie błędy.
4. Zgłoszenia z kart to lista poprawek na kolejny tydzień.
