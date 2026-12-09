# DRG-Grouper · Laravel

Importverktyg för COSMIC med Laravel 13 och React. Körs på Contabo via PHP-FPM och Nginx eller Apache, utan Docker. Ingen Node-server, köarbetare eller databas behövs i drift.

Appen läser befintliga DRG-prislistor och DRG-texter och skapar SKV-filer för 100 %, 35 % och privata ögonkliniker. Den grupperar inte patientfall från diagnoser och åtgärder.

## Krav

- PHP 8.3 eller senare och Composer 2.
- PHP-tilläggen i [Laravels driftkrav](https://laravel.com/docs/13.x/deployment#server-requirements), bland annat cURL, DOM, Fileinfo, Mbstring, OpenSSL, PDO och XML. Zip underlättar Composer-installationen.
- Nginx med PHP-FPM eller Apache med PHP och mod_rewrite.
- Node.js 24 och pnpm 11.19.0 behövs bara när JavaScript/CSS byggs.

## Installera på Contabo

Kör i serverns projektkatalog. För ett nytt checkout:

```sh
git clone https://github.com/JohanWebsmedjan/DRG-Grouper.git
cd DRG-Grouper
composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction
cp .env.example .env
php artisan key:generate --force
```

För ett befintligt checkout används `git pull --ff-only`. Skapa `.env` bara om filen saknas; bevara befintlig APP_KEY vid uppdateringar.

Redigera `.env`: ange rätt HTTPS-adress i `APP_URL`, behåll `APP_ENV=production` och `APP_DEBUG=false`. Standardinställningarna använder filbaserade sessioner och cache. Ingen databas behöver skapas eller migreras.

Bygg frontend:

```sh
npm install --global pnpm@11.19.0
pnpm install --frozen-lockfile
pnpm build
php artisan optimize
```

Peka domänens **dokumentrot på projektets `public/`**, exempelvis `/var/www/DRG-Grouper/public`. Projektroten ska inte vara dokumentrot. Ge PHP-FPM-användaren skrivrättigheter till `storage/` och `bootstrap/cache/` enligt serverns befintliga användar- och gruppupplägg.

- **Nginx:** använd direktiven i `deploy/nginx.conf` i domänens HTTPS-serverblock. Anpassa sökvägen och PHP-FPM-socketen, exempelvis `php8.3-fpm.sock` eller `php8.4-fpm.sock`.
- **Apache/kontrollpanel:** välj PHP 8.3+ och dokumentrot `public/`. Aktivera mod_rewrite och tillåt projektets `public/.htaccess` genom `AllowOverride All` för katalogen.
- Domän och HTTPS-certifikat hanteras i serverns befintliga webbserver eller kontrollpanel.
- Om HTTPS avslutas i en separat proxy måste Laravel konfigureras att lita på just den proxyn enligt [Laravel-dokumentationen](https://laravel.com/docs/13.x/requests#configuring-trusted-proxies).

Besök domänen. Kontrolladressen `/up` ska returnera HTTP 200.

Kör inte `php artisan serve` eller `pnpm dev` i produktion. Webbservern kör Laravel via PHP; färdig JavaScript och CSS levereras från `public/build/`.

## Uppdatera

```sh
git pull --ff-only
composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction
pnpm install --frozen-lockfile
pnpm build
php artisan optimize
```

Bevara `.env` och `storage/`. Om PHP-FPM använder OPcache utan tidskontroll, ladda om aktuell PHP-FPM-tjänst efter uppdateringen.

## Användning

### DRG-prislistor → SKV

1. Välj ordinarie prislista (flikar för 100 % och 35 %), ögonprislistan och Socialstyrelsens prospektiva klinikvikter (somatik) för året.
2. Lägg vid behov till Socialstyrelsens DRG-texter (fullständiga namn). Lägg till klinikvikterna för psykiatri när prislistan hämtar någon kod från psykiatrins viktlista (2027: T30N). Välj även en prisflik där om en egen psykiatri-SKV behövs.
3. Lägg till förra årets SKV-filer (valfritt, en per version). Versionen gissas från filnamnet (35, ögon, psyk) och kan ändras. En aktiv kod som finns i förra årets SKV men saknas i årets klinikvikter skrivs med sin gamla rad och slutdatum 31 december året innan, både på produkten och avgiften. Koder som redan har ett slutdatum skrivs inte igen.
4. Kontrollera årgång, flikar, konton och avrundningsregler.
5. Granska raderna och jämför vid behov med befintliga SKV-filer.
6. Bekräfta granskningen och spara respektive SKV-fil.

Samma princip som det gamla makrot i `drgCOSMICfiler_XMLoSKV.xlsm`. Socialstyrelsens klinikvikter styr kodurval, vikt, ytterfallsgränser och vårdform (SV/OV → konto). Priset läses färdigt ur prislistans kolumn Pris och räknas inte om. Om prislistan har en Vikt-kolumn måste den stämma med Socialstyrelsens vikt, annars stoppas exporten. En viktad kod som saknar pris stoppar också exporten. Koder som Socialstyrelsen inte ger någon vikt får 0, även när priscellen är tom. Har prislistan medvetet tagit en kod från psykiatrins viktlista godtas det bara om vikten stämmer exakt med psykiatrins klinikvikter; då hämtas också gränserna därifrån. Benämningen är det fullständiga DRG-namnet från Socialstyrelsens DRG-texter. Saknas filen för året, eller koden i den, används klinikvikternas DRG-korttext.

Excel måste ha sparat aktuella formelresultat. Appen kör inte makron och räknar inte om Excel-formler. Exporten använder Windows-1252, semikolon och vald radslutsvariant. Fel i underlaget blockerar export.

### ICD-10 och KVÅ → Cosmic XML

1. Välj fliken ICD-10 & KVÅ → XML och läs in eHälsomyndighetens ändringsfiler (Excel) för ICD-10-SE och KVÅ (KM och KK kan läsas in samtidigt).
2. Ange året ändringarna gäller från. Nya koder får alltid giltig från 1 januari det året och aldrig tidigare. Inaktiverade koder får giltig till 31 december året innan.
3. Granska nya, inaktiverade och ändrade titlar. Kapitel, kategorier och grupper utan registrerbar kod hoppas över men kan väljas in manuellt.
4. Bekräfta granskningen och spara `ICD10_Terminology.xml` respektive `KVÅ_Terminology.xml` (ISO-8859-1, CRLF).

### Att kontrollera senare

- Använd alltid den senaste DRG-textfilen från Socialstyrelsen (www.socialstyrelsen.se → Klassifikationer och koder → DRG). För 2027 är det `drg-text-till-norddrg-2026.xlsx` tills 2027 års fil publiceras. 2025 års fil skulle återställa 8 namn som ändrades 2026 (H64E, H64O, O25N, O25O, O27N, O27O, Q40N, X15O).
- Med 2026 års DRG-texter saknar 7 nya koder för 2027 fullständigt namn och får klinikvikternas DRG-korttext: L27C, L27E, L27O och Z84N, Z84O (nya DRG enligt Socialstyrelsens beslut om logikändringar 2027), samt X13N och Y14Z. Korttexten kan sluta på K, U eller O (komplicerat, okomplicerat, öppenvård), till exempel ”Sköld- och bisköldkörtelop K”. Bestäm om bokstaven ska skrivas ut, eller läs in 2027 års DRG-texter när de finns.
- Y14O (Sjuksköterskekontakt på distans) finns 2026 men inte i klinikvikterna 2027; Y14Z (Ssk på distans) tillkommer. Läs in 2026 års SKV-filer så avslutas Y14O med slutdatum 2026-12-31. Prova först med en kod hur COSMIC tar emot slutdatum i SKV-importen. Z72N och Z72O utgick 2016 och återinfördes 2026 med ny betydelse, ”Ej grupperbar i NordDRG”. Kontrollera att COSMIC får det nya namnet.
- Prislistan 2027 har 8 vikter med fyra decimaler (till exempel A08A 11,0415). Med standardregeln tre decimaler skrivs de som 11,042. Välj fyra decimaler under Regler om COSMIC ska få samma vikt som prislistan.

## Data och åtkomst

Filbearbetningen sker i användarens webbläsare. Excel- och SKV-filer laddas inte upp till Laravel och sparas inte på servern. Omladdning tömmer det inlästa arbetsmaterialet. Appen har ingen egen inloggning; använd serverns befintliga åtkomstskydd om åtkomsten ska begränsas.

Verkliga prislistor och referensfiler ingår inte i repot.

## Testa utan lokal webbserver

Installera Composer-beroenden inklusive utvecklingspaket och skapa en lokal `.env` med APP_KEY. Därefter:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
php artisan test
```

DRG- och terminologitesterna kontrollerar exportregler, avrundning, teckenkodning och felaktigt underlag med syntetiska Excel-filer. Laravel-testerna kontrollerar att sidan laddar de byggda tillgångarna, att hälsokontrollen fungerar och att okända rutter inte exponeras. Testerna anropar Laravel direkt utan att starta en lyssnande webbserver.

GitHub Actions kör kontrollerna på PHP 8.3 och 8.4. Produktionsimport ska även kontrolleras mot verksamhetens godkända referensfiler.

## Kodstruktur

- `routes/web.php` och `resources/views/drg.blade.php`: Laravel-sida.
- `resources/js/` och `resources/css/`: React-gränssnitt och stil.
- `lib/drg.mjs`: DRG-regler och SKV-export (klinikvikter + prislista + DRG-texter).
- `lib/terminology.mjs`: ICD-10/KVÅ-ändringsfiler och Cosmic-XML-export.
- `public/build/`: genereras av Vite, ska finnas på servern.
- `composer.lock` och `pnpm-lock.yaml`: låsta beroenden för reproducerbar installation.
