# E-Rechnung-Viewer

Macht E-Rechnungen im Browser lesbar: **XRechnung** (CII und UBL), **ZUGFeRD/Factur-X** als PDF mit eingebettetem XML
und **Peppol BIS Billing 3.0**. Dazu kommt eine Grobprüfung der Summen und Pflichtangaben.

**Online ausprobieren:** [allrounderx.de/e-rechnung-ansehen.html](https://allrounderx.de/e-rechnung-ansehen.html)

[![Der E-Rechnung-Viewer mit einer geöffneten XRechnung: Grobprüfung ohne Auffälligkeiten, Absender, Empfänger, Positionen und Summen](bilder/viewer.png)](https://allrounderx.de/e-rechnung-ansehen.html)

Der Viewer entstand für [allrounderX](https://allrounderx.de/), eine Handwerkersoftware mit E-Rechnung.
Er steht hier als offener Quelltext, damit ihn jeder prüfen, mitnehmen und in eigene Seiten einbauen kann.

## Was er kann

- **Lesen ohne Hochladen.** Die Datei verlässt den Rechner nicht. Es gibt keinen Server, keine Abrufe und keine Cookies.
- **XML und PDF.** XRechnung in CII oder UBL, Rechnungen und Gutschriften. Aus einem ZUGFeRD-PDF holt er das
  eingebettete XML selbst heraus: Er durchsucht die Ströme des PDFs und entpackt sie mit `DecompressionStream`.
  Dafür braucht er kein pdf.js.
- **Ein Blatt wie auf Papier:** Absender, Empfänger, Rechnungsdaten, Positionen mit Nachlässen, Steuer je Satz,
  Zahlungsangaben, Hinweise und Anlagen. Das Blatt lässt sich drucken oder als PDF sichern; das eingebettete XML
  lässt sich speichern.
- **Grobprüfung:**
  - **Profil:** Er erkennt es und meldet MINIMUM und BASIC WL, die nicht als E-Rechnung gelten.
  - **Pflichtangaben:** Er sucht die Angaben nach § 14 Abs. 4 UStG, soweit sie in Feldern stehen. Bei einer
    XRechnung prüft er zusätzlich die Leitweg-ID (BR-DE-15) und die Kontaktdaten.
  - **Summen:** Er rechnet jede Position, die Steuer je Satz, den Gesamtbetrag und den Zahlbetrag nach.
  - **IBAN:** Er prüft die Prüfziffer.
- **Erkennt Grenzfälle:** ZUGFeRD 1, verschlüsselte PDFs, ZIP-Archive und PDFs ohne E-Rechnung.

Die Grobprüfung ersetzt keine vollständige Prüfung nach Schema und Schematron, wie sie das Prüfwerkzeug der KoSIT
vornimmt.

## Sicherheit

Eine Rechnung ist fremder Inhalt. Darum kommt alles, was aus der Datei stammt, über `textContent` in die Seite und
nie über `innerHTML`. Eingebettete Anlagen öffnen nur als PDF, PNG oder JPEG im Browser. Alles andere, etwa HTML oder
SVG, wird nur gespeichert: Eine Blob-Adresse gehört zur einbettenden Seite und könnte dort sonst Skripte ausführen.

## Einbauen

Es gibt keinen Build-Schritt und keine Abhängigkeiten. Drei Dateien reichen:

```html
<link rel="stylesheet" href="erechnung.css">

<div class="erv" data-erechnung>
  <label class="erv-ablage" data-er="ablage">
    <input type="file" accept=".xml,.pdf" data-er="datei" class="erv-eingabe">
    <span class="erv-ablage__titel"><span class="erv-ziehen">E-Rechnung hierher ziehen oder </span><u>Datei wählen</u></span>
  </label>
  <p class="erv-meldung" data-er="meldung" role="status" hidden></p>
  <div class="erv-ausgabe" data-er="ausgabe" hidden></div>
</div>

<script src="erechnung.js" defer></script>
```

Ein Knopf mit `data-er="beispiel"` und `data-quelle="…"` lädt auf Wunsch eine Beispielrechnung. Die Farben stehen als
Variablen am Anfang von `erechnung.css`.

Ohne eigene Kopie, direkt über jsDelivr (die `1` hält bei Fassung 1.x, Fehlerbehebungen kommen von selbst):

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/allrounderx/e-rechnung-viewer@1/erechnung.css">
<script src="https://cdn.jsdelivr.net/gh/allrounderx/e-rechnung-viewer@1/erechnung.js" defer></script>
```
Lokal ansehen: Den Ordner über einen beliebigen Webserver ausliefern, zum Beispiel mit `python -m http.server`, und
`index.html` öffnen. Das Beispiel lädt der Browser per `fetch`, das geht nicht über `file://`.

## Browser

Er läuft in aktuellen Fassungen von Chrome, Edge, Firefox und Safari. Für PDFs wird `DecompressionStream` gebraucht.

## Beispiel

`beispiele/xrechnung-beispiel.xml` ist eine XRechnung 3.0 in CII mit erfundenen Daten. Der Betrieb, die Kita, die
Anschriften und die IBAN gibt es nicht.

## In English

A zero-dependency viewer for German and European e-invoices: **XRechnung** (CII and UBL), **ZUGFeRD/Factur-X** PDFs
with embedded XML and **Peppol BIS Billing 3.0**. It renders the invoice as a readable sheet and runs a quick check of
totals, VAT breakdown, mandatory fields and IBAN checksum. Everything runs in the browser; the file is never uploaded.
Embedded XML is pulled out of the PDF without pdf.js, using `DecompressionStream`. Drop in `erechnung.js` and
`erechnung.css` as shown above (the UI text is German). Free test files for seven everyday cases from the German
trades, all passing the KoSIT validator, are in `testdateien/`. Try it at
[allrounderx.de/e-rechnung-ansehen.html](https://allrounderx.de/e-rechnung-ansehen.html).

## Testdateien

Im Ordner [`testdateien/`](testdateien/) liegen sieben Fälle aus dem Handwerk, je als XRechnung in CII und UBL und als
ZUGFeRD-PDF: Privatkunde mit § 35a und Skonto, Abschlags- und Schlussrechnung mit Einbehalt, § 13b, öffentlicher
Auftraggeber mit Leitweg-ID, Gutschrift und Storno. Alle bestehen das Prüfwerkzeug der KoSIT. Dazu kommen drei absichtlich
fehlerhafte Dateien. Sie sind frei verwendbar, auch zum Testen anderer Programme.

Alle Fälle auf einer Seite, mit Knopf in den Viewer und als ZIP:
[allrounderx.de/e-rechnung-testdateien.html](https://allrounderx.de/e-rechnung-testdateien.html).

## Lizenz

[MIT](LICENSE). Rückmeldungen und Fehlerberichte gern als Issue oder an hallo@allrounderx.de.
