# Pushups 2027

Pushup-utmaning för två. Dag 1 är målet 50, sedan en till varje dag året ut.

- **Sidan:** `docs/`, ren HTML, CSS och JavaScript utan beroenden. Ligger på GitHub Pages.
- **Lagring:** ett privat Google-kalkylark med `apps-script/Code.gs` som API.

## Regler

- Når man inte dagens mål blir resten en skuld när dagen är slut.
- Allt över dagens mål en senare dag betalar äldsta skulden först.
- Extra pushups sparas inte till kommande dagar.
- Glömd reggning kan läggas in i efterhand på rätt dag. Den får då inget klockslag.

## Utseende

- Färg betyder person: blå är spelare 1, orange spelare 2. Allt annat är svart, vitt och grått. Fältet överst har den persons färg som vyn handlar om.
- Typsnittet är Archivo (SIL OFL) och ligger i `docs/fonts/`. Inget hämtas från andra sajter.

## Utan nät

`docs/sw.js` sparar sidans filer så att den går att öppna och regga i utan nät. Nytt hämtas alltid först, så inget versionsnummer behöver ändras. Nya filer som sidan behöver ska läggas till i listan `FILES`. API-svar och den personliga länken sparas aldrig där.

## Widget till iPhone

`docs/widget.html` sätter ihop `rules.js`, `widget.js` och den personliga länken till ett skript för gratisappen Scriptable. Det sker i telefonen, så länken lämnar den inte. Ändras `widget.js` eller `rules.js` måste koden kopieras in i Scriptable igen.

## Säkerhet

- Var och en har en personlig länk med en slumpad nyckel efter `#`. Den delen skickas aldrig till webbservern. Länken är alltså som ett lösenord.
- API:t kräver nyckeln för både läsning och skrivning, och man kan bara ändra sina egna reggningar.
- Skriptet kommer bara åt det egna kalkylarket (`@OnlyCurrentDoc`).
- Nycklarna finns i arkets flik `Spelare`, aldrig i det här repot. Byt en läckt nyckel genom att ändra både nyckeln och länken där (64 tecken, 0–9 och a–f).

## Utveckling

    npm test
    npm run dev        # dag 1
    npm run dev 45     # 45 dagar demodata

Ändras `Code.gs` måste den klistras in i Apps Script och publiceras som en ny version av samma implementering.
