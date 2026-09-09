# DRG-Grouper

Svenskt importverktyg för att läsa DRG-prislistor och DRG-texter, granska regler och exportera tre SKV-versioner till COSMIC: 100 %, 35 % och privata ögonkliniker.

Appen skapar importfiler från befintliga DRG-koder. Den grupperar inte patientfall från diagnoser och åtgärder.

## Användning

1. Öppna den adress som konfigurerats på Contabo.
2. Välj ordinarie Excel-prislista, ögonprislista och DRG-textlista.
3. Kontrollera årgång, valda flikar, konton och avrundningsregler.
4. Granska raderna och jämför vid behov med befintliga SKV-filer.
5. Bekräfta granskningen och spara respektive SKV-fil.

Excel måste ha sparat aktuella formelresultat. Appen läser resultaten men kör inte Excel-makron eller räknar om Excel-formler. Exporten använder Windows-1252, semikolon och vald radslutsvariant. Fel i underlaget blockerar export.

## Drift på Contabo med Docker Compose

Förutsätter en Linux-server med Git, Docker Engine och Docker Compose-plugin. Kör följande **på Contabo-servern**, inte på användarnas datorer:

```sh
git clone https://github.com/JohanWebsmedjan/DRG-Grouper.git
cd DRG-Grouper
docker compose up -d --build
docker compose ps
curl --fail http://127.0.0.1:8085/healthz
```

Anslut serverns befintliga reverse proxy till `http://127.0.0.1:8085` och konfigurera önskad domän och HTTPS där. Porten binds endast på Contabo-serverns loopback-adress för att kunna användas bakom den proxyn. Om proxyn själv kör i Docker behöver den i stället nå tjänsten `drg-grouper:80` via ett gemensamt Docker-nätverk.

Exempel för en befintlig Nginx-proxy, inuti domänens HTTPS-serverblock:

```nginx
location / {
    proxy_pass http://127.0.0.1:8085;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Använd en egen domän eller subdomän med appen på `/`. Inga serveruppgifter eller domännamn är hårdkodade. Appen har ingen egen inloggning; använd befintligt åtkomstskydd i proxyn om åtkomst ska begränsas.

Uppdatering:

```sh
git pull --ff-only
docker compose up -d --build
```

## Alternativ: befintlig webbserver

Bygg på servern eller i CI med Node.js 24 och pnpm 11.19.0:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Publicera **innehållet i `dist-static/`** i webbserverns dokumentrot. Källkodens `index.html` kan inte öppnas direkt som en fil. Ingen Node.js-process behövs i produktion efter bygget.

## Teknik och data

React, TypeScript, Vite och SheetJS. Contabo levererar statiska filer; inlästa Excel- och SKV-filer bearbetas i användarens webbläsare och laddas inte upp till servern. Ingen databas behövs. Omladdning tömmer det inlästa arbetsmaterialet.

## Kontroll och begränsningar

`pnpm test` kör syntetiska tester för export, avrundning, teckenkodning och felaktigt underlag. Produktionsbygget körs med `pnpm build`. Verkliga prislistor, referensfiler och personliga sökvägar ingår inte i repot. Kontrollera exporter mot verksamhetens godkända referensfiler före produktionsimport. Docker-konfigurationen behöver också verifieras på målservern.
