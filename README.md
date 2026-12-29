# JuliasLeesavontuur

Een leesavontuur met Pac-Man, losse verhalen en vijf avonturen van elk twaalf hoofdstukken:

- **Avontuur in Spanje**: zoek PePeRu en verzamel zes zonnetjes.
- **Het Geheim van de 6 Lichtkristallen**: verzamel zes lichtkristallen.
- **De vijf in Congo**: maak een reisboek en verzamel zes fotostickers.
- **De Tuin van de Wensboom**: help anderen en verdien zes toversterren.
- **Bommie zingt in Leuven**: help Bommie naar haar concert en verzamel zes muzieknoten.

Kies zelf de leessnelheid en druk op Pauze als je meer tijd nodig hebt.
Uitgelezen verhalen en beloningen worden in de browser opgeslagen. De knop
‘Wis alle voortgang’ verwijdert de voortgang van alle verhalen op dat apparaat.

## Testen

Open `index.html` in een browser. Voor de automatische browsertest zijn Node.js 22
of hoger en Google Chrome nodig:

```sh
node tests/reading-app.test.cjs
```

Stel `CHROME_BIN` in als Chrome niet als `google-chrome` beschikbaar is.
