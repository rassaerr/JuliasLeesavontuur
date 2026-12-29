# JuliasLeesavontuur

Een leesavontuur met Pac-Man, losse verhalen en vier avonturen van elk twaalf hoofdstukken:

- **Het Geheim van de 6 Lichtkristallen**: verzamel zes lichtkristallen.
- **De Tuin van de Wensboom**: help anderen en verdien zes toversterren.
- **Waar is PePeRu? Avontuur in Andalusië**: zoek PePeRu en verzamel zes zonnetjes.
- **De vijf in Congo**: maak een reisboek en verzamel zes fotostickers.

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
