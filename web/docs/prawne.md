# Dokumenty prawne: co musi sprawdzić prawnik

Regulamin i polityka prywatności są w aplikacji (`/pl/terms`, `/pl/privacy`) i mają na górze czerwoną informację „wersja robocza”. Szkic umowy powierzenia danych jest w pliku `umowa-powierzenia.md`. Te dokumenty nie są poradą prawną. Przed sprzedażą na większą skalę musi je sprawdzić prawnik.

## 1. Uzupełnić (miejsca w nawiasach kwadratowych)
- Nazwa spółki, adres, NIP i e-mail kontaktowy (regulamin, polityka, umowa powierzenia).
- Dostawca hostingu i bazy danych.
- Dostawca przechowywania kopii zapasowych.
- Jak długo trzymamy dane twórców bez kontaktu: dziś wpisane jest **180 dni**.
- Jak długo trzymamy kopie zapasowe: dziś wpisane jest **30 dni**. Usuwanie starszych kopii ustawia się w samym dysku w chmurze, w regułach usuwania plików.

## 2. Decyzje, które musi podjąć prawnik
1. **Rola Nabloki wobec danych twórców.** Dziś zakładamy, że Nabloki przetwarza je na zlecenie firmy (marki albo agencji), a administratorem jest firma. Czy to się zgadza także wtedy, gdy marka pisze ze wspólnej domeny Nabloki?
2. **Podstawa pierwszego maila do twórcy.** Dziś to prawnie uzasadniony interes, z adresem wziętym z publicznego profilu, informacją o źródle i wypisem w każdym mailu. Czy to wystarcza w Polsce i w krajach, do których piszemy? Dotyczy zwłaszcza Niemiec (UWG) i Kanady (CASL).
3. **Przekazywanie danych do USA i do pośredników** (Anthropic, kie.ai, Deepgram, TypeSafe AI, dostawcy powiadomień). Dla kie.ai trzeba ustalić siedzibę, miejsce przetwarzania i warunki przechowywania danych.: standardowe klauzule umowne UE albo ramy Data Privacy Framework, osobno dla każdego dostawcy.
4. **Nagrania głosu twórców.** Zamiana mowy na tekst przy sprawdzaniu filmów: czy potrzebna jest osobna informacja w umowie z twórcą?
5. **AI Act (przejrzystość).** Czy maile pisane przez agenta muszą mówić, że przygotowała je AI? Dziś każdą wiadomość zatwierdza człowiek, chyba że firma wybierze inaczej.
6. **Oznaczanie reklam.** Agent wymaga od twórcy oznaczenia #reklama albo #ad. Czy to wystarcza wobec wytycznych UOKiK i przepisów innych krajów?
7. **Branże z ograniczeniami** (alkohol, suplementy, leki, finanse, hazard): lista zasad jest w `lib/rules.ts`. Ktoś musi ją sprawdzić dla każdego rynku.
8. **Regulamin:**
   - odpowiedzialność za decyzje zatwierdzone kliknięciem,
   - limit odpowiedzialności,
   - prawo właściwe i sąd,
   - zasady okresu próbnego i blokady konta.
9. **Umowy z twórcami** przygotowywane przez agenta (`lib/production`, `lib/payees.ts`): wzór klauzul, licencja na treści, podatki i rachunki.

## 3. Co program już robi (do opisania w dokumentach)
- **Wypis:** jest w każdym pierwszym mailu i przypomnieniu, działa trwale, także w kolejnych kampaniach.
- **Usunięcie danych twórcy** jednym kliknięciem, eksport danych (JSON) i usunięcie całego konta firmy.
- **Szyfrowanie:**
  - haseł i tokenów do skrzynek, sklepów i kurierów,
  - kopii zapasowych,
  - połączeń.
- **Filmy od twórców:** są pobierane tylko do sprawdzenia i usuwane zaraz po nim. Zostaje tylko wynik.
- **Klient agencji** widzi plan i wyniki bez stawek twórców.
- **Powiadomienia na telefon:** zapisujemy tylko techniczny adres przeglądarki, bez numeru telefonu.

## 4. Przed startem
- [ ] Uzupełnione dane spółki we wszystkich trzech dokumentach.
- [ ] Prawnik zatwierdził politykę, regulamin i umowę powierzenia, a czerwona informacja „wersja robocza” jest zdjęta (tekst `legal.*.draft` w `messages/pl.json` i `en.json`).
- [ ] Podpisane umowy powierzenia z dostawcami: hosting, Anthropic, kie.ai (jeśli włączony), API Direct, Deepgram, TypeSafe AI (jeśli włączony), dysk na kopie, poczta.
- [ ] Rejestr czynności przetwarzania prowadzony przez spółkę.
