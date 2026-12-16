# E-Rechnung-Testdateien aus dem Handwerk

Freie Testdateien für alle, die E-Rechnungen lesen, prüfen oder verarbeiten: sieben Fälle, wie sie im Handwerk und am
Bau täglich vorkommen, je als **XRechnung 3.0 in CII**, als **XRechnung 3.0 in UBL** und als **ZUGFeRD-PDF**
(Profil EN 16931 mit eingebettetem XML). Dazu kommen drei absichtlich fehlerhafte Dateien.

Die Dateien sind keine Handarbeit. Erzeugt hat sie der Rechnungsteil von [allrounderX](https://allrounderx.de/), also
genau der Weg, auf dem echte Rechnungen hinausgehen. Betrieb, Kunden, Anschriften, Steuer-IDs und IBAN sind erfunden,
alle Mailadressen enden auf `.example`.

**Geprüft:** Alle 15 XRechnungen und das XML aller 7 ZUGFeRD-PDFs bestehen das Prüfwerkzeug der KoSIT (Validator
1.6.3, Konfiguration XRechnung 3.0.2 vom 31.08.2026). Ansehen lassen sich alle im
[E-Rechnung-Viewer](https://allrounderx.de/e-rechnung-ansehen.html).

**Alle Fälle auf einer Seite**, mit Knopf in den Viewer und allen 25 Dateien als ZIP:
[allrounderx.de/e-rechnung-testdateien.html](https://allrounderx.de/e-rechnung-testdateien.html)

## Die Fälle

| Datei | Fall | Was daran zu sehen ist |
|---|---|---|
| `01-rechnung-privat-35a-skonto` | Badsanierung für eine Privatkundin | Lohnkosten nach § 35a EStG als eigener Vermerk (`IncludedNote` mit `SubjectCode` AAI), 2 % Skonto mit Frist in den Zahlungsbedingungen |
| `01-…xrechnung-cii-mit-pdf.xml` | dieselbe Rechnung | XRechnung mit dem Rechnungsblatt als PDF-Anlage (BG-24, Base64) |
| `02-abschlagsrechnung` | 1. Abschlag Flachdachsanierung | Teilbetrag an eine Hausverwaltung, mit Bestellnummer |
| `03-schlussrechnung-abzug-einbehalt` | Schlussrechnung zum Abschlag | Abschlag als bereits bezahlter Betrag (BT-113), 5 % Sicherheitseinbehalt bis zum Ende der Gewährleistung |
| `04-bauleistung-13b` | Elektroinstallation für einen Bauunternehmer | Steuerschuldnerschaft des Leistungsempfängers nach § 13b UStG: Kategorie AE, 0 %, USt-IdNr. beider Seiten, Befreiungsgrund |
| `05-oeffentlicher-auftraggeber-leitweg` | Wartung für eine Gemeinde | Leitweg-ID als Käuferreferenz (BT-10), wie sie öffentliche Auftraggeber verlangen |
| `06-gutschrift` | Gutschrift zu einer Reparatur | Rechnungsart 381 mit Verweis auf die Rechnung (BG-3) |
| `07-stornorechnung` | Storno eines Notdiensteinsatzes | Rechnungsart 384, negative Beträge, Verweis auf die stornierte Rechnung |

Jede Datei gibt es in drei Formen: `.xrechnung-cii.xml`, `.xrechnung-ubl.xml` und `.zugferd.pdf`.

Gutschrift und Storno tragen kein eigenes Leistungsdatum, sie verweisen auf die Rechnung. Das Prüfwerkzeug der KoSIT
nimmt beide so an, und auch die Grobprüfung des Viewers verlangt bei einer Gutschrift (381) oder Korrektur (384) mit
Verweis auf die Rechnung kein eigenes Datum.

## Absichtlich fehlerhaft

Im Ordner `fehlerhaft/` liegen drei XRechnungen, an denen genau eine Angabe verändert wurde:

| Datei | Fehler | KoSIT | Viewer |
|---|---|---|---|
| `summe-falsch` | Gesamtbetrag um 63 € zu hoch | abgewiesen, BR-CO-15 und BR-CO-16 | 2 Fehler: Gesamt- und Zahlbetrag gehen nicht auf |
| `leitweg-id-fehlt` | Käuferreferenz entfernt | abgewiesen, BR-DE-15 | 1 Fehler: Leitweg-ID fehlt |
| `iban-pruefziffer-falsch` | zwei Ziffern der IBAN vertauscht | **angenommen** | 1 Fehler: Prüfziffer passt nicht |

Der letzte Fall zeigt, dass eine bestandene Prüfung nicht heißt, dass die Bankverbindung stimmt: Die Prüfziffer der
IBAN gehört nicht zu den Regeln der Norm.

## In English

Free test files from the German trades: seven everyday cases (private customer with § 35a labour costs and early-payment
discount, progress invoice, final invoice with prepayment and retention, reverse charge under § 13b UStG, public buyer
with Leitweg-ID, credit note, cancellation invoice), each as XRechnung 3.0 CII, XRechnung 3.0 UBL and ZUGFeRD PDF
(EN 16931). All pass the KoSIT validator; three files in `fehlerhaft/` are broken on purpose. All parties and bank
details are invented. Licence: MIT, like the rest of the repository.
