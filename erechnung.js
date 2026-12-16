/* E-Rechnung ansehen (e-rechnung-ansehen.html): liest XRechnung (CII und UBL) und ZUGFeRD/Factur-X-PDFs im Browser und
   zeigt sie als Blatt, dazu eine Grobprüfung (Summen, Pflichtangaben, Profil, IBAN).

   Die Datei verlässt den Rechner nicht – kein Abruf, kein Hochladen. Nur das Beispiel und die Testdateien kommen vom
   Server, und zwar als eigene Dateien dieser Website.

   Ein PDF wird nach dem eingebetteten XML durchsucht: Ein Strom darf nie in einem Objektstrom stecken (PDF 1.7, 7.5.7),
   die Anlage steht also immer offen in der Datei, roh oder mit Flate gepackt. Entpackt wird mit DecompressionStream –
   pdf.js hätte das auch gekonnt, wöge aber allein ein Megabyte.

   Alles, was aus der Datei kommt, geht über textContent in die Seite, nie über innerHTML: Eine Rechnung ist fremder Inhalt.
   Aus demselben Grund öffnet eine Anlage nur als PDF oder Rasterbild im Browser; alles andere (HTML, SVG) wird nur
   gespeichert – eine Blob-Adresse gehört zu dieser Website und dürfte sonst hier Skripte ausführen. */
(function () {
  "use strict";
  var feld = document.querySelector("[data-erechnung]");
  if (!feld) return;
  function teil(name) { return feld.querySelector('[data-er="' + name + '"]'); }
  var eingabe = teil("datei"), ablage = teil("ablage"), meldung = teil("meldung"), ausgabe = teil("ausgabe"), beispiel = teil("beispiel");
  var GRENZE = 30 * 1024 * 1024;
  var blobs = [];

  /* ---------- Bausteine ---------- */

  function el(tag, klasse, inhalt) {
    var e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (inhalt != null) {
      (Array.isArray(inhalt) ? inhalt : [inhalt]).forEach(function (k) {
        if (k == null || k === "") return;
        e.appendChild(typeof k === "string" || typeof k === "number" ? document.createTextNode(String(k)) : k);
      });
    }
    return e;
  }

  function melden(text, art) {
    meldung.textContent = text || "";
    meldung.className = "erv-meldung" + (art ? " erv-meldung--" + art : "");
    meldung.hidden = !text;
  }

  /* ---------- XML lesen, ohne auf Präfixe zu achten ---------- */

  function kinder(knoten, name) {
    var r = [];
    if (!knoten) return r;
    for (var k = knoten.firstElementChild; k; k = k.nextElementSibling) if (k.localName === name) r.push(k);
    return r;
  }
  function alle(knoten, pfad) {
    var akt = knoten ? [knoten] : [];
    pfad.split("/").forEach(function (t) {
      var neu = [];
      akt.forEach(function (a) { neu = neu.concat(kinder(a, t)); });
      akt = neu;
    });
    return akt;
  }
  function eins(knoten, pfad) { return alle(knoten, pfad)[0] || null; }
  function text(knoten, pfad) {
    var k = pfad ? eins(knoten, pfad) : knoten;
    return k ? k.textContent.replace(/\s+/g, " ").trim() : "";
  }
  /* Text mit Zeilen (Beschreibungen, Hinweise): nur Ränder und Leerzeilen weg. */
  function absatz(knoten, pfad) {
    var k = pfad ? eins(knoten, pfad) : knoten;
    return k ? k.textContent.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  }
  function zahl(knoten, pfad) {
    var t = text(knoten, pfad);
    if (t === "") return null;
    var w = parseFloat(t);
    return isNaN(w) ? null : w;
  }
  function attr(knoten, pfad, name) {
    var k = pfad ? eins(knoten, pfad) : knoten;
    return k ? (k.getAttribute(name) || "") : "";
  }

  /* CII schreibt Daten als 20261209 (Format 102), UBL als 2026-12-09. */
  function datum(t) {
    t = (t || "").trim();
    var m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(t);
    return m ? m[3] + "." + m[2] + "." + m[1] : t;
  }
  function datumWert(t) {
    var m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(t || "");
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  }

  /* ---------- Wörter zu den Codelisten ---------- */

  var ARTEN = {
    "380": "Rechnung", "381": "Gutschrift", "383": "Belastungsanzeige", "384": "Rechnungskorrektur",
    "386": "Vorauszahlungsrechnung", "389": "Gutschrift im Gutschriftverfahren", "326": "Teilrechnung",
    "875": "Abschlagsrechnung (Bauleistung)", "876": "Teilschlussrechnung (Bauleistung)", "877": "Schlussrechnung (Bauleistung)",
    "751": "Rechnungsinformation"
  };
  var ZAHLARTEN = {
    "1": "nicht festgelegt", "10": "Barzahlung", "20": "Scheck", "30": "Überweisung", "31": "Überweisung",
    "42": "Zahlung auf ein Bankkonto", "48": "Kartenzahlung", "49": "Lastschrift", "54": "Kreditkarte", "55": "Debitkarte",
    "57": "Dauerauftrag", "58": "SEPA-Überweisung", "59": "SEPA-Lastschrift", "68": "Online-Zahlung", "97": "Verrechnung",
    "ZZZ": "nach Vereinbarung"
  };
  var STEUERARTEN = {
    S: "Umsatzsteuer", Z: "Nullsatz", E: "steuerbefreit", AE: "Steuerschuldnerschaft des Leistungsempfängers",
    K: "innergemeinschaftliche Lieferung", G: "Ausfuhr", O: "nicht steuerbar", L: "Kanarische Inseln", M: "Ceuta und Melilla"
  };
  var EINHEITEN = {
    C62: "Stück", H87: "Stück", EA: "Stück", HUR: "Std.", MIN: "Min.", DAY: "Tag", WEE: "Woche", MON: "Monat", ANN: "Jahr",
    MTR: "m", MTK: "m²", MTQ: "m³", CMT: "cm", MMT: "mm", KMT: "km", KGM: "kg", GRM: "g", TNE: "t", LTR: "l",
    SET: "Satz", PR: "Paar", LS: "pauschal", XPK: "Packung", XRO: "Rolle", XBX: "Karton", XSA: "Sack", P1: "%",
    KWH: "kWh", KWT: "kW"
  };

  /* BT-24 sagt, nach welchen Regeln die Rechnung geschrieben ist. MINIMUM und BASIC WL tragen nicht alle Pflichtangaben
     und gelten nicht als E-Rechnung (BMF-Schreiben vom 15.10.2024). */
  function profil(kennung) {
    var k = (kennung || "").toLowerCase();
    var x = /xrechnung_(\d+\.\d+)/.exec(k);
    if (k.indexOf("kosit:extension:xrechnung") >= 0) return { name: "XRechnung Extension" + (x ? " " + x[1] : ""), xrechnung: true, gueltig: true };
    if (x) return { name: "XRechnung " + x[1], xrechnung: true, gueltig: true };
    if (k.indexOf("xrechnung") >= 0) return { name: "XRechnung", xrechnung: true, gueltig: true };
    if (/minimum/.test(k)) return { name: "Profil MINIMUM", gueltig: false };
    if (/basicwl|basic-wl|basic_wl/.test(k)) return { name: "Profil BASIC WL", gueltig: false };
    if (/extended/.test(k)) return { name: "Profil EXTENDED", gueltig: true };
    if (/:basic/.test(k)) return { name: "Profil BASIC", gueltig: true };
    if (k.indexOf("peppol.eu:2017:poacc:billing:3.0") >= 0) return { name: "Peppol BIS Billing 3.0", gueltig: true };
    if (/^urn:cen\.eu:en16931:2017$/.test(k)) return { name: "Profil EN 16931", gueltig: true };
    if (k.indexOf("en16931") >= 0) return { name: "EN 16931", gueltig: true };
    return { name: kennung ? "unbekanntes Profil" : "ohne Profilangabe", gueltig: null };
  }

  /* ---------- Parteien ---------- */

  function parteiCii(p) {
    if (!p) return null;
    var steuer = alle(p, "SpecifiedTaxRegistration/ID");
    var a = eins(p, "PostalTradeAddress");
    return {
      name: text(p, "Name"),
      handelsname: text(p, "SpecifiedLegalOrganization/TradingBusinessName"),
      register: text(p, "SpecifiedLegalOrganization/ID"),
      zusatz: text(p, "Description"),
      zeilen: [text(a, "LineOne"), text(a, "LineTwo"), text(a, "LineThree")].filter(Boolean),
      plz: text(a, "PostcodeCode"), ort: text(a, "CityName"), land: text(a, "CountryID"),
      ustid: steuer.filter(function (s) { return s.getAttribute("schemeID") === "VA"; }).map(function (s) { return text(s); })[0] || "",
      steuernr: steuer.filter(function (s) { return s.getAttribute("schemeID") === "FC"; }).map(function (s) { return text(s); })[0] || "",
      kontakt: text(p, "DefinedTradeContact/PersonName") || text(p, "DefinedTradeContact/DepartmentName"),
      telefon: text(p, "DefinedTradeContact/TelephoneUniversalCommunication/CompleteNumber"),
      mail: text(p, "DefinedTradeContact/EmailURIUniversalCommunication/URIID"),
      adresse: text(p, "URIUniversalCommunication/URIID"),
      kennung: text(p, "ID") || text(p, "GlobalID")
    };
  }
  function parteiUbl(p) {
    if (!p) return null;
    var a = eins(p, "PostalAddress");
    var steuer = alle(p, "PartyTaxScheme");
    function schema(id) {
      return steuer.filter(function (s) { return text(s, "TaxScheme/ID").toUpperCase() === id; }).map(function (s) { return text(s, "CompanyID"); })[0] || "";
    }
    return {
      name: text(p, "PartyLegalEntity/RegistrationName") || text(p, "PartyName/Name"),
      handelsname: text(p, "PartyName/Name") !== text(p, "PartyLegalEntity/RegistrationName") ? text(p, "PartyName/Name") : "",
      register: text(p, "PartyLegalEntity/CompanyID"),
      zusatz: text(p, "PartyLegalEntity/CompanyLegalForm"),
      zeilen: [text(a, "StreetName"), text(a, "AdditionalStreetName"), text(a, "AddressLine/Line")].filter(Boolean),
      plz: text(a, "PostalZone"), ort: text(a, "CityName"), land: text(a, "Country/IdentificationCode"),
      ustid: schema("VAT"), steuernr: schema("FC"),
      kontakt: text(p, "Contact/Name"), telefon: text(p, "Contact/Telephone"), mail: text(p, "Contact/ElectronicMail"),
      adresse: text(p, "EndpointID"),
      kennung: text(p, "PartyIdentification/ID")
    };
  }

  /* ---------- CII (ZUGFeRD, Factur-X, XRechnung in CII) ---------- */

  function lesenCii(root) {
    var ctx = eins(root, "ExchangedDocumentContext");
    var kopf = eins(root, "ExchangedDocument");
    var tx = eins(root, "SupplyChainTradeTransaction");
    var ag = eins(tx, "ApplicableHeaderTradeAgreement");
    var lf = eins(tx, "ApplicableHeaderTradeDelivery");
    var ab = eins(tx, "ApplicableHeaderTradeSettlement");
    var su = eins(ab, "SpecifiedTradeSettlementHeaderMonetarySummation");
    var waehrung = text(ab, "InvoiceCurrencyCode") || "EUR";

    function zuschlaege(knoten) {
      return alle(knoten, "SpecifiedTradeAllowanceCharge").map(function (z) {
        return {
          zuschlag: text(z, "ChargeIndicator/Indicator") === "true",
          betrag: zahl(z, "ActualAmount"), prozent: zahl(z, "CalculationPercent"), basis: zahl(z, "BasisAmount"),
          grund: text(z, "Reason") || text(z, "ReasonCode"),
          kategorie: text(z, "CategoryTradeTax/CategoryCode"), satz: zahl(z, "CategoryTradeTax/RateApplicablePercent")
        };
      });
    }

    var positionen = alle(tx, "IncludedSupplyChainTradeLineItem").map(function (z) {
      var vereinbarung = eins(z, "SpecifiedLineTradeAgreement");
      var abrechnung = eins(z, "SpecifiedLineTradeSettlement");
      var menge = eins(z, "SpecifiedLineTradeDelivery/BilledQuantity");
      var status = text(z, "AssociatedDocumentLineDocument/LineStatusReasonCode");
      return {
        nr: text(z, "AssociatedDocumentLineDocument/LineID"),
        name: text(z, "SpecifiedTradeProduct/Name"),
        beschreibung: absatz(z, "SpecifiedTradeProduct/Description"),
        notiz: absatz(z, "AssociatedDocumentLineDocument/IncludedNote/Content"),
        artikel: text(z, "SpecifiedTradeProduct/SellerAssignedID"),
        menge: menge ? zahl(menge) : null, einheit: menge ? menge.getAttribute("unitCode") || "" : "",
        preis: zahl(vereinbarung, "NetPriceProductTradePrice/ChargeAmount"),
        basismenge: zahl(vereinbarung, "NetPriceProductTradePrice/BasisQuantity"),
        brutto: zahl(vereinbarung, "GrossPriceProductTradePrice/ChargeAmount"),
        kategorie: text(abrechnung, "ApplicableTradeTax/CategoryCode"),
        satz: zahl(abrechnung, "ApplicableTradeTax/RateApplicablePercent"),
        nachlaesse: zuschlaege(abrechnung),
        netto: zahl(abrechnung, "SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount"),
        zeitraum: [datum(text(abrechnung, "BillingSpecifiedPeriod/StartDateTime/DateTimeString")), datum(text(abrechnung, "BillingSpecifiedPeriod/EndDateTime/DateTimeString"))],
        /* EXTENDED kennt Gruppen- und Hinweiszeilen; sie zählen nicht in die Summe der Positionen. */
        zaehlt: !/^(GROUP|INFORMATION)$/.test(status)
      };
    });

    var steuern = alle(ab, "ApplicableTradeTax").map(function (s) {
      return {
        kategorie: text(s, "CategoryCode"), satz: zahl(s, "RateApplicablePercent"),
        basis: zahl(s, "BasisAmount"), betrag: zahl(s, "CalculatedAmount"),
        grund: text(s, "ExemptionReason"), grundcode: text(s, "ExemptionReasonCode")
      };
    });

    /* BT-110 kann zweimal stehen, einmal in der Buchungswährung. Es zählt die Rechnungswährung. */
    var steuerSumme = alle(su, "TaxTotalAmount").filter(function (t) { var c = t.getAttribute("currencyID"); return !c || c === waehrung; })[0];

    var zahlwege = alle(ab, "SpecifiedTradeSettlementPaymentMeans").map(function (z) {
      return {
        code: text(z, "TypeCode"), info: text(z, "Information"),
        iban: text(z, "PayeePartyCreditorFinancialAccount/IBANID") || text(z, "PayeePartyCreditorFinancialAccount/ProprietaryID"),
        inhaber: text(z, "PayeePartyCreditorFinancialAccount/AccountName"),
        bic: text(z, "PayeeSpecifiedCreditorFinancialInstitution/BICID"),
        lastschriftIban: text(z, "PayerPartyDebtorFinancialAccount/IBANID"),
        karte: text(z, "ApplicableTradeSettlementFinancialCard/ID")
      };
    });
    var bedingungen = alle(ab, "SpecifiedTradePaymentTerms");

    var anlagen = alle(ag, "AdditionalReferencedDocument").filter(function (d) { return eins(d, "AttachmentBinaryObject") || text(d, "URIID"); }).map(function (d) {
      var b = eins(d, "AttachmentBinaryObject");
      return { name: (b && b.getAttribute("filename")) || text(d, "Name") || text(d, "IssuerAssignedID") || "Anlage",
               titel: text(d, "Name"), mime: b ? b.getAttribute("mimeCode") || "" : "", daten: b ? b.textContent : "", uri: text(d, "URIID") };
    });

    return {
      syntax: "CII",
      kennung: text(ctx, "GuidelineSpecifiedDocumentContextParameter/ID"),
      prozess: text(ctx, "BusinessProcessSpecifiedDocumentContextParameter/ID"),
      nummer: text(kopf, "ID"), art: text(kopf, "TypeCode"),
      datum: datum(text(kopf, "IssueDateTime/DateTimeString")),
      notizen: alle(kopf, "IncludedNote").map(function (n) { return absatz(n, "Content"); }).filter(Boolean),
      waehrung: waehrung,
      verkaeufer: parteiCii(eins(ag, "SellerTradeParty")),
      kaeufer: parteiCii(eins(ag, "BuyerTradeParty")),
      empfaenger: parteiCii(eins(ab, "PayeeTradeParty")),
      lieferort: parteiCii(eins(lf, "ShipToTradeParty")),
      referenz: text(ag, "BuyerReference"),
      bestellung: text(ag, "BuyerOrderReferencedDocument/IssuerAssignedID"),
      auftrag: text(ag, "SellerOrderReferencedDocument/IssuerAssignedID"),
      vertrag: text(ag, "ContractReferencedDocument/IssuerAssignedID"),
      projekt: [text(ag, "SpecifiedProcuringProject/ID"), text(ag, "SpecifiedProcuringProject/Name")].filter(Boolean).join(" · "),
      vorrechnung: alle(ab, "InvoiceReferencedDocument").map(function (d) {
        var t = text(d, "FormattedIssueDateTime/DateTimeString");
        return text(d, "IssuerAssignedID") + (t ? " vom " + datum(t) : "");
      }).join(", "),
      leistungsdatum: datum(text(lf, "ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString")),
      zeitraum: [datum(text(ab, "BillingSpecifiedPeriod/StartDateTime/DateTimeString")), datum(text(ab, "BillingSpecifiedPeriod/EndDateTime/DateTimeString"))],
      faellig: bedingungen.map(function (b) { return datum(text(b, "DueDateDateTime/DateTimeString")); }).filter(Boolean)[0] || "",
      bedingungen: bedingungen.map(function (b) { return absatz(b, "Description"); }).filter(Boolean),
      mandat: bedingungen.map(function (b) { return text(b, "DirectDebitMandateID"); }).filter(Boolean)[0] || "",
      glaeubiger: text(ab, "CreditorReferenceID"),
      verwendungszweck: text(ab, "PaymentReference"),
      zahlwege: zahlwege,
      positionen: positionen,
      zuschlaege: zuschlaege(ab),
      steuern: steuern,
      summen: {
        positionen: zahl(su, "LineTotalAmount"), zuschlaege: zahl(su, "ChargeTotalAmount"), abschlaege: zahl(su, "AllowanceTotalAmount"),
        netto: zahl(su, "TaxBasisTotalAmount"), steuer: steuerSumme ? zahl(steuerSumme) : null, rundung: zahl(su, "RoundingAmount"),
        brutto: zahl(su, "GrandTotalAmount"), bezahlt: zahl(su, "TotalPrepaidAmount"), zahlbetrag: zahl(su, "DuePayableAmount")
      },
      anlagen: anlagen
    };
  }

  /* ---------- UBL (XRechnung in UBL, Peppol) ---------- */

  function lesenUbl(root) {
    var gutschrift = root.localName === "CreditNote";
    var waehrung = text(root, "DocumentCurrencyCode") || "EUR";
    var lf = eins(root, "Delivery");

    function zuschlaege(knoten) {
      return kinder(knoten, "AllowanceCharge").map(function (z) {
        return {
          zuschlag: text(z, "ChargeIndicator") === "true",
          betrag: zahl(z, "Amount"), prozent: zahl(z, "MultiplierFactorNumeric"), basis: zahl(z, "BaseAmount"),
          grund: text(z, "AllowanceChargeReason") || text(z, "AllowanceChargeReasonCode"),
          kategorie: text(z, "TaxCategory/ID"), satz: zahl(z, "TaxCategory/Percent")
        };
      });
    }

    var positionen = kinder(root, gutschrift ? "CreditNoteLine" : "InvoiceLine").map(function (z) {
      var menge = eins(z, gutschrift ? "CreditedQuantity" : "InvoicedQuantity");
      var preis = eins(z, "Price");
      var preisnachlass = eins(preis, "AllowanceCharge");
      return {
        nr: text(z, "ID"),
        name: text(z, "Item/Name"),
        beschreibung: absatz(z, "Item/Description"),
        notiz: absatz(z, "Note"),
        artikel: text(z, "Item/SellersItemIdentification/ID"),
        menge: menge ? zahl(menge) : null, einheit: menge ? menge.getAttribute("unitCode") || "" : "",
        preis: zahl(preis, "PriceAmount"), basismenge: zahl(preis, "BaseQuantity"),
        brutto: preisnachlass ? zahl(preisnachlass, "BaseAmount") : null,
        kategorie: text(z, "Item/ClassifiedTaxCategory/ID"), satz: zahl(z, "Item/ClassifiedTaxCategory/Percent"),
        nachlaesse: zuschlaege(z),
        netto: zahl(z, "LineExtensionAmount"),
        zeitraum: [datum(text(z, "InvoicePeriod/StartDate")), datum(text(z, "InvoicePeriod/EndDate"))],
        zaehlt: true
      };
    });

    /* Zwei TaxTotal sind erlaubt: eines mit Aufschlüsselung in der Rechnungswährung, eines nur mit dem Betrag in der
       Buchungswährung. */
    var steuerTotal = kinder(root, "TaxTotal").filter(function (t) { return kinder(t, "TaxSubtotal").length; })[0] || eins(root, "TaxTotal");
    var steuern = kinder(steuerTotal, "TaxSubtotal").map(function (s) {
      return {
        kategorie: text(s, "TaxCategory/ID"), satz: zahl(s, "TaxCategory/Percent"),
        basis: zahl(s, "TaxableAmount"), betrag: zahl(s, "TaxAmount"),
        grund: text(s, "TaxCategory/TaxExemptionReason"), grundcode: text(s, "TaxCategory/TaxExemptionReasonCode")
      };
    });
    var su = eins(root, "LegalMonetaryTotal");
    var zahlwege = kinder(root, "PaymentMeans").map(function (z) {
      return {
        code: text(z, "PaymentMeansCode"), info: attr(z, "PaymentMeansCode", "name"),
        iban: text(z, "PayeeFinancialAccount/ID"), inhaber: text(z, "PayeeFinancialAccount/Name"),
        bic: text(z, "PayeeFinancialAccount/FinancialInstitutionBranch/ID"),
        lastschriftIban: text(z, "PaymentMandate/PayerFinancialAccount/ID"),
        karte: text(z, "CardAccount/PrimaryAccountNumberID"),
        zweck: text(z, "PaymentID"), mandat: text(z, "PaymentMandate/ID"), faellig: datum(text(z, "PaymentDueDate"))
      };
    });
    var anlagen = kinder(root, "AdditionalDocumentReference").filter(function (d) { return eins(d, "Attachment"); }).map(function (d) {
      var b = eins(d, "Attachment/EmbeddedDocumentBinaryObject");
      return { name: (b && b.getAttribute("filename")) || text(d, "ID") || "Anlage", titel: text(d, "DocumentDescription"),
               mime: b ? b.getAttribute("mimeCode") || "" : "", daten: b ? b.textContent : "", uri: text(d, "Attachment/ExternalReference/URI") };
    });
    var glaeubiger = kinder(eins(root, "AccountingSupplierParty/Party"), "PartyIdentification")
      .filter(function (p) { return attr(p, "ID", "schemeID") === "SEPA"; }).map(function (p) { return text(p, "ID"); })[0] || "";
    var lieferort = null;
    if (eins(lf, "DeliveryLocation") || eins(lf, "DeliveryParty")) {
      var la = eins(lf, "DeliveryLocation/Address");
      lieferort = { name: text(lf, "DeliveryParty/PartyName/Name"), zeilen: [text(la, "StreetName"), text(la, "AdditionalStreetName")].filter(Boolean),
                    plz: text(la, "PostalZone"), ort: text(la, "CityName"), land: text(la, "Country/IdentificationCode") };
    }

    return {
      syntax: "UBL",
      kennung: text(root, "CustomizationID"), prozess: text(root, "ProfileID"),
      nummer: text(root, "ID"), art: text(root, gutschrift ? "CreditNoteTypeCode" : "InvoiceTypeCode"),
      datum: datum(text(root, "IssueDate")),
      notizen: kinder(root, "Note").map(function (n) { return absatz(n); }).filter(Boolean),
      waehrung: waehrung,
      verkaeufer: parteiUbl(eins(root, "AccountingSupplierParty/Party")),
      kaeufer: parteiUbl(eins(root, "AccountingCustomerParty/Party")),
      empfaenger: eins(root, "PayeeParty") ? parteiUbl(eins(root, "PayeeParty")) : null,
      lieferort: lieferort,
      referenz: text(root, "BuyerReference"),
      bestellung: text(root, "OrderReference/ID") === "NA" ? "" : text(root, "OrderReference/ID"),
      auftrag: text(root, "OrderReference/SalesOrderID"),
      vertrag: text(root, "ContractDocumentReference/ID"),
      projekt: text(root, "ProjectReference/ID"),
      vorrechnung: kinder(root, "BillingReference").map(function (b) {
        var t = text(b, "InvoiceDocumentReference/IssueDate");
        return text(b, "InvoiceDocumentReference/ID") + (t ? " vom " + datum(t) : "");
      }).join(", "),
      leistungsdatum: datum(text(lf, "ActualDeliveryDate")),
      zeitraum: [datum(text(root, "InvoicePeriod/StartDate")), datum(text(root, "InvoicePeriod/EndDate"))],
      faellig: datum(text(root, "DueDate")) || zahlwege.map(function (z) { return z.faellig; }).filter(Boolean)[0] || "",
      bedingungen: kinder(root, "PaymentTerms").map(function (b) { return absatz(b, "Note"); }).filter(Boolean),
      mandat: zahlwege.map(function (z) { return z.mandat; }).filter(Boolean)[0] || "",
      glaeubiger: glaeubiger,
      verwendungszweck: zahlwege.map(function (z) { return z.zweck; }).filter(Boolean)[0] || "",
      zahlwege: zahlwege,
      positionen: positionen,
      zuschlaege: zuschlaege(root),
      steuern: steuern,
      summen: {
        positionen: zahl(su, "LineExtensionAmount"), zuschlaege: zahl(su, "ChargeTotalAmount"), abschlaege: zahl(su, "AllowanceTotalAmount"),
        netto: zahl(su, "TaxExclusiveAmount"), steuer: zahl(steuerTotal, "TaxAmount"), rundung: zahl(su, "PayableRoundingAmount"),
        brutto: zahl(su, "TaxInclusiveAmount"), bezahlt: zahl(su, "PrepaidAmount"), zahlbetrag: zahl(su, "PayableAmount")
      },
      anlagen: anlagen
    };
  }

  /* ---------- Datei → Rechnung ---------- */

  function bytesZuText(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder("utf-16be").decode(bytes);
    var anfang = latin(bytes.subarray(0, 200));
    var m = /encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(anfang);
    var kodierung = m ? m[1].toLowerCase() : "utf-8";
    try { return new TextDecoder(kodierung).decode(bytes); } catch (f) { return new TextDecoder("utf-8").decode(bytes); }
  }

  function latin(bytes) {
    var s = "", n = 0x8000;
    for (var i = 0; i < bytes.length; i += n) s += String.fromCharCode.apply(null, bytes.subarray(i, i + n));
    return s;
  }

  function lesenXml(textInhalt, huelle) {
    var doc = new DOMParser().parseFromString(textInhalt.replace(/^﻿/, ""), "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("Die Datei ist kein gültiges XML. Sie ist beschädigt oder keine E-Rechnung.");
    var root = doc.documentElement, ns = root.namespaceURI || "";
    var r;
    if (root.localName === "CrossIndustryInvoice") r = lesenCii(root);
    else if ((root.localName === "Invoice" || root.localName === "CreditNote") && ns.indexOf("urn:oasis:names:specification:ubl:schema:xsd:") === 0) r = lesenUbl(root);
    else if (root.localName === "CrossIndustryDocument") throw new Error("Das ist eine ZUGFeRD-Rechnung der Version 1. Sie gilt seit 2025 nicht mehr als E-Rechnung; lesbar ist nur das PDF selbst.");
    else throw new Error("In der Datei steht keine E-Rechnung: erwartet ist XRechnung (CII oder UBL) oder ZUGFeRD.");
    r.huelle = huelle || null;
    r.profil = profil(r.kennung);
    return r;
  }

  /* Die Ströme eines PDFs: Wörterbuch, Anfang und Ende der Daten. Die Länge steht direkt oder als Verweis auf ein
     eigenes Objekt; fehlt sie, gilt das nächste „endstream“ ohne das Zeilenende davor. */
  function stroeme(s) {
    var liste = [], re = /stream(\r\n|\n|\r)/g, m;
    while ((m = re.exec(s))) {
      if (s.slice(m.index - 3, m.index) === "end") continue;
      var vor = s.slice(Math.max(0, m.index - 4000), m.index);
      if (!/>>\s*$/.test(vor)) continue;
      var wb = vor.slice(vor.lastIndexOf("obj") + 3);
      var start = m.index + m[0].length, ende = -1;
      var l = /\/Length\s+(\d+)(\s+(\d+)\s+R)?/.exec(wb);
      if (l && !l[2]) ende = start + parseInt(l[1], 10);
      else if (l) {
        var ziel = new RegExp("(^|[^0-9])" + l[1] + "\\s+" + l[3] + "\\s+obj\\s*(\\d+)").exec(s);
        if (ziel) ende = start + parseInt(ziel[2], 10);
      }
      if (ende < 0 || s.slice(ende, ende + 12).indexOf("endstream") < 0) {
        ende = s.indexOf("endstream", start);
        if (ende < 0) break;
        if (s.charAt(ende - 1) === "\n") ende--;
        if (s.charAt(ende - 1) === "\r") ende--;
      }
      liste.push({ wb: wb, start: start, ende: ende });
      re.lastIndex = ende;
    }
    return liste;
  }

  async function entpacken(daten) {
    var strom = new Blob([daten]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(strom).arrayBuffer());
  }

  async function stromDaten(bytes, st) {
    var roh = bytes.subarray(st.start, st.ende);
    if (/\/Filter\s*(\[\s*)?\/FlateDecode\s*\]?/.test(st.wb)) {
      if (/\/Filter\s*\[\s*\/\w+\s+\/\w+/.test(st.wb)) return null;
      return await entpacken(roh);
    }
    if (/\/Filter/.test(st.wb)) return null;
    return roh;
  }

  var ERECHNUNG = /CrossIndustryInvoice|urn:oasis:names:specification:ubl:schema:xsd:(Invoice|CreditNote)-2|CrossIndustryDocument/;

  async function ausPdf(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("Dieser Browser kann PDF-Anlagen nicht entpacken. Bitte mit einem aktuellen Chrome, Edge, Firefox oder Safari öffnen.");
    var s = latin(bytes);
    var alleStroeme = stroeme(s);
    var anlagen = alleStroeme.filter(function (st) { return /\/EmbeddedFile/.test(st.wb); });
    /* /Type/EmbeddedFile darf fehlen. Dann werden die übrigen Ströme versucht, Bilder und Schriften ausgenommen. */
    var weitere = alleStroeme.filter(function (st) { return anlagen.indexOf(st) < 0 && !/\/Subtype\s*\/Image|\/Length1|\/FontFile|\/Type\s*\/(XRef|ObjStm|Metadata)/.test(st.wb) && st.ende - st.start < 10485760; });
    var gefunden = [];
    var reihen = [anlagen, weitere.slice(0, 400)];
    for (var r = 0; r < reihen.length && !gefunden.length; r++) {
      for (var i = 0; i < reihen[r].length; i++) {
        var daten;
        try { daten = await stromDaten(bytes, reihen[r][i]); } catch (f) { daten = null; }
        if (!daten || daten.length < 50) continue;
        var anfang = latin(daten.subarray(0, 4000));
        if (!/^\s*(﻿|\xEF\xBB\xBF)?\s*</.test(anfang) && !/^\xFF\xFE|^\xFE\xFF/.test(anfang)) continue;
        var t = bytesZuText(daten);
        if (ERECHNUNG.test(t.slice(0, 4000))) gefunden.push({ text: t, bytes: daten });
      }
    }
    if (!gefunden.length) {
      if (/\/Encrypt\s/.test(s)) throw new Error("Das PDF ist verschlüsselt. Eine eingebettete E-Rechnung lässt sich darin nicht lesen.");
      throw new Error("In diesem PDF steckt keine E-Rechnung. Es ist eine „sonstige Rechnung“ – oder die Rechnungsdaten liegen als eigene XML-Datei bei.");
    }
    var namen = (s.match(/\/(?:UF|F)\s*\(([^)]{1,80})\)/g) || []).map(function (x) { return x.replace(/^\/(?:UF|F)\s*\(/, "").replace(/\)$/, ""); });
    var name = namen.filter(function (n) { return /\.xml$/i.test(n); })[0] || "e-rechnung.xml";
    var rechnung = lesenXml(gefunden[0].text, "PDF");
    rechnung.xmlBytes = gefunden[0].bytes;
    rechnung.xmlName = name;
    return rechnung;
  }

  async function lesenDatei(bytes) {
    var kopf = latin(bytes.subarray(0, 1024));
    if (kopf.indexOf("%PDF-") >= 0) return ausPdf(bytes);
    if (/^\s*(\xEF\xBB\xBF)?\s*</.test(kopf) || bytes[0] === 0xFF || bytes[0] === 0xFE) return lesenXml(bytesZuText(bytes), null);
    if (kopf.slice(0, 2) === "PK") throw new Error("Das ist ein ZIP-Archiv. Bitte entpacken und die XML- oder PDF-Datei daraus öffnen.");
    throw new Error("Diese Datei ist weder XML noch PDF.");
  }

  /* ---------- Grobprüfung ---------- */

  function r2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }
  function weicht(a, b, toleranz) { return Math.abs(a - b) > (toleranz || 0.01) + 1e-9; }
  function summe(liste) { return liste.reduce(function (a, b) { return a + (b || 0); }, 0); }

  function ibanGueltig(iban) {
    var i = iban.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(i)) return false;
    var umgestellt = i.slice(4) + i.slice(0, 4), rest = 0;
    for (var k = 0; k < umgestellt.length; k++) {
      var c = umgestellt.charCodeAt(k);
      var teilstueck = c >= 65 ? String(c - 55) : umgestellt.charAt(k);
      for (var j = 0; j < teilstueck.length; j++) rest = (rest * 10 + (teilstueck.charCodeAt(j) - 48)) % 97;
    }
    return rest === 1;
  }

  function pruefen(r, euro) {
    var befunde = [];
    function f(t) { befunde.push({ stufe: "fehler", text: t }); }
    function h(t) { befunde.push({ stufe: "hinweis", text: t }); }
    function ok(t) { befunde.push({ stufe: "ok", text: t }); }
    var s = r.summen, v = r.verkaeufer || {}, k = r.kaeufer || {};

    /* Format */
    if (r.profil.gueltig === false) f("Die Datei ist im " + r.profil.name + " geschrieben. Dieses Profil gilt nicht als E-Rechnung, weil Pflichtangaben fehlen dürfen. Bitten Sie den Absender um eine Rechnung im Profil EN 16931 oder als XRechnung.");
    else if (r.profil.gueltig === null) h("Die Datei nennt kein bekanntes Profil (" + (r.kennung || "keine Angabe") + "). Gelesen ist sie trotzdem; ob der Empfänger sie annimmt, ist offen.");
    else ok("Format erkannt: " + formatName(r) + ".");

    /* Pflichtangaben nach § 14 Abs. 4 UStG, soweit sie in Feldern stehen */
    var fehlend = [];
    if (!r.nummer) fehlend.push("Rechnungsnummer");
    if (!r.datum) fehlend.push("Rechnungsdatum");
    if (!v.name) fehlend.push("Name des Rechnungsstellers");
    if (!v.ort) fehlend.push("Anschrift des Rechnungsstellers");
    if (!k.name) fehlend.push("Name des Empfängers");
    if (!k.ort) fehlend.push("Anschrift des Empfängers");
    if (!r.positionen.length) fehlend.push("Positionen");
    if (fehlend.length) f("Es fehlt: " + fehlend.join(", ") + ".");
    var klein = s.brutto != null && Math.abs(s.brutto) <= 250;
    if (!v.ustid && !v.steuernr) {
      (klein ? h : f)("Weder Steuernummer noch USt-IdNr. des Rechnungsstellers stehen in den Daten" + (klein ? " – bei einer Kleinbetragsrechnung bis 250 Euro ist das erlaubt." : ". Eine davon ist Pflicht (§ 14 Abs. 4 Nr. 2 UStG)."));
    }
    var zeilenZeitraum = r.positionen.some(function (p) { return p.zeitraum[0] || p.zeitraum[1]; });
    /* Gutschrift (381) und Rechnungskorrektur (384) mit Verweis auf die Rechnung (BG-3): Die Leistung und ihr Datum
       stehen in der Rechnung, auf die sie sich beziehen. Das Prüfwerkzeug der KoSIT nimmt solche Belege ohne eigenes
       Datum an, und ein Hinweis darauf schickte den Leser einem Fehler nach, den es nicht gibt. */
    var korrektur = (r.art === "381" || r.art === "384") && !!r.vorrechnung;
    if (!r.leistungsdatum && !r.zeitraum[0] && !r.zeitraum[1] && !zeilenZeitraum && !korrektur)
      h("Leistungsdatum oder Leistungszeitraum stehen nicht in den Feldern. Sie sind Pflicht (§ 14 Abs. 4 Nr. 6 UStG); manchmal stehen sie nur im Text der Rechnung.");
    if (!fehlend.length && (v.ustid || v.steuernr)) ok("Nummer, Datum, beide Anschriften und die Steuernummer des Absenders sind vorhanden.");

    /* XRechnung: die Regeln, an denen Portale am häufigsten abweisen */
    if (r.profil.xrechnung) {
      if (!r.referenz) f("Die Käuferreferenz (Leitweg-ID) fehlt. In einer XRechnung ist sie Pflicht (Regel BR-DE-15).");
      var xr = [];
      if (!v.kontakt) xr.push("Ansprechpartner des Absenders");
      if (!v.telefon) xr.push("seine Telefonnummer");
      if (!v.mail) xr.push("seine E-Mail-Adresse");
      if (!v.plz) xr.push("Postleitzahl des Absenders");
      if (!k.plz) xr.push("Postleitzahl des Empfängers");
      if (!r.zahlwege.length) xr.push("Zahlungsart");
      if (!v.adresse || !k.adresse) xr.push("elektronische Adressen beider Seiten");
      if (xr.length) h("Für eine XRechnung fehlt: " + xr.join(", ") + ". Ein Portal kann die Rechnung deshalb abweisen.");
    }

    /* Summenprobe */
    var zaehlende = r.positionen.filter(function (p) { return p.zaehlt; });
    var abweichungen = [];
    zaehlende.forEach(function (p) {
      if (p.menge == null || p.preis == null || p.netto == null) return;
      var nl = summe(p.nachlaesse.filter(function (z) { return !z.zuschlag; }).map(function (z) { return z.betrag; }));
      var zs = summe(p.nachlaesse.filter(function (z) { return z.zuschlag; }).map(function (z) { return z.betrag; }));
      var erwartet = r2(p.menge * p.preis / (p.basismenge || 1) - nl + zs);
      if (weicht(erwartet, p.netto, 0.02))
        abweichungen.push("Position " + (p.nr || "?") + ": " + zahlText(p.menge) + " × " + euro(p.preis, 4) + (nl ? " − " + euro(nl) : "") + (zs ? " + " + euro(zs) : "") + " ergibt " + euro(erwartet) + ", in der Rechnung steht " + euro(p.netto) + ".");
    });
    if (abweichungen.length) h("Eine Position rechnet nicht auf: " + abweichungen.slice(0, 3).join(" ") + (abweichungen.length > 3 ? " Und " + (abweichungen.length - 3) + " weitere." : ""));

    var probe = [];
    var posSumme = r2(summe(zaehlende.map(function (p) { return p.netto; })));
    if (s.positionen != null && weicht(posSumme, s.positionen)) probe.push("Die Positionen ergeben " + euro(posSumme) + ", als Summe steht " + euro(s.positionen) + " da.");
    var abschl = s.abschlaege != null ? s.abschlaege : r2(summe(r.zuschlaege.filter(function (z) { return !z.zuschlag; }).map(function (z) { return z.betrag; })));
    var zuschl = s.zuschlaege != null ? s.zuschlaege : r2(summe(r.zuschlaege.filter(function (z) { return z.zuschlag; }).map(function (z) { return z.betrag; })));
    if (s.positionen != null && s.netto != null && weicht(r2(s.positionen - abschl + zuschl), s.netto))
      probe.push("Summe der Positionen " + euro(s.positionen) + (abschl ? " − Nachlass " + euro(abschl) : "") + (zuschl ? " + Zuschlag " + euro(zuschl) : "") + " ergibt " + euro(r2(s.positionen - abschl + zuschl)) + ", als Nettobetrag steht " + euro(s.netto) + " da.");
    r.steuern.forEach(function (g) {
      var name = steuerName(g);
      var gleich = function (x) { return x.kategorie === g.kategorie && Math.abs((x.satz || 0) - (g.satz || 0)) < 1e-6; };
      var basis = r2(summe(zaehlende.filter(gleich).map(function (p) { return p.netto; }))
        - summe(r.zuschlaege.filter(function (z) { return !z.zuschlag && gleich(z); }).map(function (z) { return z.betrag; }))
        + summe(r.zuschlaege.filter(function (z) { return z.zuschlag && gleich(z); }).map(function (z) { return z.betrag; })));
      if (g.basis != null && zaehlende.some(gleich) && weicht(basis, g.basis)) probe.push(name + ": Die Positionen ergeben eine Bemessungsgrundlage von " + euro(basis) + ", angegeben sind " + euro(g.basis) + ".");
      if (g.basis != null && g.betrag != null && g.satz != null && weicht(r2(g.basis * g.satz / 100), g.betrag))
        probe.push(name + ": " + euro(g.basis) + " × " + zahlText(g.satz) + " % ergibt " + euro(r2(g.basis * g.satz / 100)) + ", angegeben sind " + euro(g.betrag) + ".");
      if (/^(E|AE|K|G|O)$/.test(g.kategorie) && !g.grund && !g.grundcode)
        h("Für „" + (STEUERARTEN[g.kategorie] || g.kategorie) + "“ fehlt der Grund in den Daten" + (g.kategorie === "AE" ? ", etwa der Hinweis „Steuerschuldnerschaft des Leistungsempfängers“ nach § 13b UStG" : "") + ".");
      if (g.kategorie === "AE" && g.betrag) probe.push("Bei Steuerschuldnerschaft des Leistungsempfängers darf keine Umsatzsteuer ausgewiesen sein; hier stehen " + euro(g.betrag) + ".");
    });
    var steuerSumme = r2(summe(r.steuern.map(function (g) { return g.betrag; })));
    if (s.steuer != null && r.steuern.length && weicht(steuerSumme, s.steuer)) probe.push("Die Steuerbeträge ergeben " + euro(steuerSumme) + ", als Umsatzsteuer steht " + euro(s.steuer) + " da.");
    if (s.netto != null && s.brutto != null && weicht(r2(s.netto + (s.steuer || 0)), s.brutto)) probe.push("Netto " + euro(s.netto) + " + Umsatzsteuer " + euro(s.steuer || 0) + " ergibt " + euro(r2(s.netto + (s.steuer || 0))) + ", als Gesamtbetrag steht " + euro(s.brutto) + " da.");
    if (s.brutto != null && s.zahlbetrag != null && weicht(r2(s.brutto - (s.bezahlt || 0) + (s.rundung || 0)), s.zahlbetrag)) probe.push("Gesamtbetrag " + euro(s.brutto) + (s.bezahlt ? " − bereits bezahlt " + euro(s.bezahlt) : "") + " ergibt " + euro(r2(s.brutto - (s.bezahlt || 0) + (s.rundung || 0))) + ", als Zahlbetrag steht " + euro(s.zahlbetrag) + " da.");
    if (probe.length) probe.forEach(f);
    else if (s.brutto != null) ok("Die Summen gehen auf: Positionen, Nachlässe, Steuer, Gesamt- und Zahlbetrag.");

    /* Zahlung */
    r.zahlwege.forEach(function (z) {
      [z.iban, z.lastschriftIban].filter(Boolean).forEach(function (iban) {
        if (/^[A-Za-z]{2}\d{2}/.test(iban.replace(/\s/g, "")) && !ibanGueltig(iban)) f("Die IBAN " + ibanText(iban) + " ist ungültig: Die Prüfziffer passt nicht. Nicht überweisen, beim Absender nachfragen.");
      });
    });
    var mitIban = r.zahlwege.filter(function (z) { return z.iban; });
    if (mitIban.length && mitIban.every(function (z) { return !/^[A-Za-z]{2}\d{2}/.test(z.iban.replace(/\s/g, "")) || ibanGueltig(z.iban); })) ok("Die IBAN ist gültig aufgebaut (Prüfziffer stimmt). Ob sie dem Absender gehört, sagt die Prüfziffer nicht.");
    if (s.zahlbetrag > 0 && !r.faellig && !r.bedingungen.length) h("Weder Fälligkeit noch Zahlungsbedingungen stehen in den Daten.");
    var d = datumWert(r.datum);
    if (d && d.getTime() > Date.now() + 86400000) h("Das Rechnungsdatum " + r.datum + " liegt in der Zukunft.");

    return befunde;
  }

  /* ---------- Darstellung ---------- */

  function zahlText(w, stellen) {
    if (w == null) return "";
    return w.toLocaleString("de-DE", { minimumFractionDigits: stellen != null ? Math.min(stellen, 2) : 0, maximumFractionDigits: stellen != null ? stellen : 4 });
  }
  function ibanText(i) { return i.replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim(); }
  function steuerName(g) {
    if (g.kategorie === "S" || (g.satz && !STEUERARTEN[g.kategorie])) return "Umsatzsteuer " + zahlText(g.satz) + " %";
    return (STEUERARTEN[g.kategorie] || g.kategorie || "Steuer") + (g.satz ? " " + zahlText(g.satz) + " %" : "");
  }
  function formatName(r) {
    if (r.huelle === "PDF") return "ZUGFeRD/Factur-X (PDF mit XML), " + r.profil.name;
    if (r.profil.xrechnung) return r.profil.name + " in " + r.syntax;
    return "E-Rechnung in " + r.syntax + ", " + r.profil.name;
  }

  function zeilen(p) {
    if (!p) return [];
    var z = [];
    if (p.name) z.push(el("strong", null, p.name));
    if (p.handelsname) z.push(el("span", null, p.handelsname));
    p.zeilen.forEach(function (x) { z.push(el("span", null, x)); });
    var ort = [p.plz, p.ort].filter(Boolean).join(" ");
    if (ort) z.push(el("span", null, ort));
    if (p.land && p.land !== "DE") z.push(el("span", null, p.land));
    return z;
  }

  function partei(titel, p, extra) {
    var block = el("div", "erv-partei", [el("h3", null, titel)].concat(zeilen(p)));
    if (extra) extra.forEach(function (x) { if (x[1]) block.appendChild(el("span", "erv-klein", x[0] + ": " + x[1])); });
    return block;
  }

  function dl(paare) {
    var liste = el("dl", "erv-daten");
    paare.forEach(function (p) {
      if (!p[1]) return;
      liste.appendChild(el("div", null, [el("dt", null, p[0]), el("dd", null, p[1])]));
    });
    return liste;
  }

  function speichern(name, bytes, mime) {
    var url = URL.createObjectURL(new Blob([bytes], { type: mime || "application/octet-stream" }));
    blobs.push(url);
    var a = el("a", "textverweis", "speichern");
    a.href = url;
    a.download = name.replace(/[\\/:*?"<>|]+/g, "_");
    return a;
  }

  function base64(daten) {
    var b = atob(daten.replace(/\s+/g, "")), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }

  function zeigen(r, dateiname) {
    blobs.forEach(function (u) { URL.revokeObjectURL(u); });
    blobs = [];
    var euro = function (w, stellen) {
      if (w == null) return "";
      try { return w.toLocaleString("de-DE", { style: "currency", currency: r.waehrung, minimumFractionDigits: 2, maximumFractionDigits: stellen || 2 }); }
      catch (f) { return zahlText(w, stellen || 2) + " " + r.waehrung; }
    };
    var befunde = pruefen(r, euro);
    var zaehlung = { ok: 0, hinweis: 0, fehler: 0 };
    befunde.forEach(function (b) { zaehlung[b.stufe]++; });

    ausgabe.textContent = "";

    /* Ergebnis der Grobprüfung */
    var stufe = zaehlung.fehler ? "fehler" : zaehlung.hinweis ? "hinweis" : "ok";
    var satz = zaehlung.fehler ? zaehlung.fehler + " Fehler" +(zaehlung.hinweis ? " und " + zaehlung.hinweis + (zaehlung.hinweis === 1 ? " Hinweis" : " Hinweise") : "") + " gefunden"
      : zaehlung.hinweis ? "Keine Fehler, " + zaehlung.hinweis + (zaehlung.hinweis === 1 ? " Hinweis" : " Hinweise")
      : "Keine Auffälligkeiten gefunden";
    var pruefung = el("section", "erv-pruefung erv-pruefung--" + stufe, [
      el("h3", null, "Grobprüfung: " + satz),
      el("ul", null, befunde.map(function (b) { return el("li", "erv-befund erv-befund--" + b.stufe, [el("span", "erv-marke", b.stufe === "ok" ? "In Ordnung" : b.stufe === "hinweis" ? "Hinweis" : "Fehler"), " ", b.text]); })),
      el("p", "erv-klein", "Die Grobprüfung rechnet nach und sucht Pflichtangaben. Sie ersetzt nicht die Prüfung nach allen Regeln der Norm (Schema und Schematron), wie sie das Prüfwerkzeug der KoSIT vornimmt.")
    ]);

    /* Knöpfe */
    var knoepfe = el("div", "erv-knoepfe");
    var drucken = el("button", "knopf knopf--hell", "Drucken oder als PDF sichern");
    drucken.type = "button";
    drucken.addEventListener("click", function () {
      document.documentElement.classList.add("erv-druck");
      window.print();
    });
    knoepfe.appendChild(drucken);
    if (r.xmlBytes) {
      var x = speichern(r.xmlName, r.xmlBytes, "application/xml");
      x.className = "knopf knopf--hell";
      x.textContent = "XML-Daten speichern";
      knoepfe.appendChild(x);
    }
    var neu = el("button", "knopf knopf--hell", "Andere Datei öffnen");
    neu.type = "button";
    neu.addEventListener("click", function () { eingabe.value = ""; eingabe.click(); });
    knoepfe.appendChild(neu);

    /* Das Blatt */
    var art = ARTEN[r.art] || ("Rechnung (Art " + r.art + ")");
    var blatt = el("article", "erv-blatt");
    blatt.setAttribute("aria-label", art + " " + r.nummer);
    blatt.appendChild(el("header", "erv-kopf", [
      el("div", null, [el("p", "erv-art", art), el("h3", "erv-nummer", r.nummer ? "Nr. " + r.nummer : "ohne Nummer")]),
      el("p", "erv-format", formatName(r))
    ]));
    blatt.appendChild(el("div", "erv-parteien", [
      partei("Von", r.verkaeufer),
      partei("An", r.kaeufer),
      r.lieferort && (r.lieferort.name || r.lieferort.ort) ? partei("Leistungsort", r.lieferort) : null
    ]));
    var zeitraum = r.zeitraum[0] || r.zeitraum[1] ? [r.zeitraum[0], r.zeitraum[1]].filter(Boolean).join(" bis ") : "";
    blatt.appendChild(dl([
      ["Rechnungsdatum", r.datum],
      ["Leistungsdatum", r.leistungsdatum],
      ["Leistungszeitraum", zeitraum],
      ["Fällig am", r.faellig],
      ["Käuferreferenz", r.referenz],
      ["Bestellnummer", r.bestellung],
      ["Auftrag des Absenders", r.auftrag],
      ["Vertrag", r.vertrag],
      ["Projekt", r.projekt],
      ["Bezug auf Rechnung", r.vorrechnung]
    ]));

    /* Positionen */
    var mitSatz = r.positionen.some(function (p) { return p.satz != null; });
    var kopfzeile = ["Pos.", "Bezeichnung", "Menge", "Einzelpreis"].concat(mitSatz ? ["USt"] : []).concat(["Betrag"]);
    var tabelle = el("table", "erv-positionen");
    var thead = el("thead", null, el("tr", null, kopfzeile.map(function (k, i) { var th = el("th", i >= 2 ? "erv-zahl" : null, k); th.scope = "col"; return th; })));
    var tbody = el("tbody");
    r.positionen.forEach(function (p) {
      var bez = el("td", "erv-bez", [el("span", "erv-posname", p.name || "(ohne Bezeichnung)")]);
      if (p.artikel) bez.appendChild(el("span", "erv-klein", "Art.-Nr. " + p.artikel));
      if (p.beschreibung && p.beschreibung !== p.name) bez.appendChild(el("span", "erv-beschreibung", p.beschreibung));
      if (p.notiz) bez.appendChild(el("span", "erv-beschreibung", p.notiz));
      if (p.zeitraum[0] || p.zeitraum[1]) bez.appendChild(el("span", "erv-klein", "Zeitraum " + p.zeitraum.filter(Boolean).join(" bis ")));
      p.nachlaesse.forEach(function (z) {
        bez.appendChild(el("span", "erv-klein", (z.zuschlag ? "Zuschlag" : "Nachlass") + (z.grund ? " (" + z.grund + ")" : "") + ": " + (z.zuschlag ? "+ " : "− ") + euro(z.betrag) + (z.prozent ? ", " + zahlText(z.prozent) + " %" : "")));
      });
      if (p.brutto != null && p.preis != null && weicht(p.brutto, p.preis, 0.00001)) bez.appendChild(el("span", "erv-klein", "Listenpreis " + euro(p.brutto, 4)));
      var zeile = el("tr", p.zaehlt ? null : "erv-nebenzeile", [
        el("td", "erv-pos", p.nr),
        bez,
        el("td", "erv-zahl", [zahlText(p.menge), " ", EINHEITEN[p.einheit] || p.einheit]),
        el("td", "erv-zahl", euro(p.preis, 4) + (p.basismenge && p.basismenge !== 1 ? " je " + zahlText(p.basismenge) : ""))
      ].concat(mitSatz ? [el("td", "erv-zahl", p.satz != null ? zahlText(p.satz) + " %" : "")] : []).concat([el("td", "erv-zahl", euro(p.netto))]));
      tbody.appendChild(zeile);
    });
    tabelle.appendChild(thead);
    tabelle.appendChild(tbody);
    blatt.appendChild(el("div", "erv-rollen", tabelle));

    /* Summen */
    var s = r.summen;
    var sm = el("table", "erv-summen");
    function summenzeile(text, wert, klasse) {
      if (wert == null || wert === "") return;
      sm.appendChild(el("tr", klasse || null, [el("th", null, text), el("td", "erv-zahl", wert)]));
    }
    var mitAbzug = (s.abschlaege || s.zuschlaege || r.zuschlaege.length);
    if (mitAbzug) summenzeile("Summe der Positionen", euro(s.positionen));
    r.zuschlaege.forEach(function (z) { summenzeile((z.zuschlag ? "Zuschlag" : "Nachlass") + (z.grund ? " (" + z.grund + ")" : "") + (z.prozent ? " " + zahlText(z.prozent) + " %" : ""), (z.zuschlag ? "+ " : "− ") + euro(z.betrag)); });
    summenzeile("Nettobetrag", euro(s.netto));
    r.steuern.forEach(function (g) { summenzeile(steuerName(g) + (g.basis != null ? " auf " + euro(g.basis) : ""), euro(g.betrag)); });
    summenzeile("Gesamtbetrag", euro(s.brutto), "erv-summe");
    if (s.bezahlt) summenzeile("Bereits bezahlt", "− " + euro(s.bezahlt));
    if (s.rundung) summenzeile("Rundung", euro(s.rundung));
    if (s.zahlbetrag != null && (s.bezahlt || s.rundung || weicht(s.zahlbetrag, s.brutto || 0))) summenzeile("Zu zahlen", euro(s.zahlbetrag), "erv-summe");
    blatt.appendChild(sm);
    r.steuern.filter(function (g) { return g.grund || g.grundcode; }).forEach(function (g) {
      blatt.appendChild(el("p", "erv-hinweistext", (g.grund || "") + (g.grundcode ? " (" + g.grundcode + ")" : "")));
    });

    /* Zahlung */
    var zahlung = el("section", "erv-abschnitt", [el("h4", null, "Zahlung")]);
    /* Ein Kasten je Zahlungsweg; Verwendungszweck, Mandat und Gläubiger-ID gehören zum letzten (die Fälligkeit steht
       schon oben bei den Rechnungsdaten). */
    var allgemein = [["Verwendungszweck", r.verwendungszweck], ["Mandatsreferenz", r.mandat], ["Gläubiger-ID", r.glaeubiger]];
    (r.zahlwege.length ? r.zahlwege : [null]).forEach(function (z, i, liste) {
      var paare = z ? [
        ["Zahlungsart", (ZAHLARTEN[z.code] || (z.code ? "Code " + z.code : "")) + (z.info ? " (" + z.info + ")" : "")],
        ["IBAN", z.iban ? ibanText(z.iban) : ""],
        ["BIC", z.bic],
        ["Kontoinhaber", z.inhaber],
        ["Abbuchung von", z.lastschriftIban ? ibanText(z.lastschriftIban) : ""],
        ["Karte", z.karte ? "endet auf " + z.karte.slice(-4) : ""]
      ] : [];
      if (i === liste.length - 1) paare = paare.concat(allgemein);
      if (paare.some(function (p) { return p[1]; })) zahlung.appendChild(dl(paare));
    });
    r.bedingungen.forEach(function (b) { zahlung.appendChild(el("p", "erv-hinweistext", b)); });
    if (r.empfaenger && r.empfaenger.name) zahlung.appendChild(el("p", "erv-klein", "Zahlungsempfänger: " + r.empfaenger.name));
    blatt.appendChild(zahlung);

    if (r.notizen.length) {
      blatt.appendChild(el("section", "erv-abschnitt", [el("h4", null, "Hinweise in der Rechnung")].concat(r.notizen.map(function (n) { return el("p", "erv-hinweistext", n); }))));
    }

    if (r.anlagen.length) {
      var al = el("ul", "erv-anlagen");
      r.anlagen.forEach(function (a) {
        var li = el("li", null, [el("span", null, a.name + (a.titel && a.titel !== a.name ? " – " + a.titel : ""))]);
        if (a.daten) {
          var bytes;
          try { bytes = base64(a.daten); } catch (f) { bytes = null; }
          if (bytes) {
            li.appendChild(el("span", "erv-klein", " (" + Math.max(1, Math.round(bytes.length / 1024)) + " KB) "));
            var sicher = /^(application\/pdf|image\/png|image\/jpeg)$/i.test(a.mime);
            if (sicher) {
              var url = URL.createObjectURL(new Blob([bytes], { type: a.mime.toLowerCase() }));
              blobs.push(url);
              var oeffnen = el("a", "textverweis", "öffnen");
              oeffnen.href = url; oeffnen.target = "_blank"; oeffnen.rel = "noopener";
              li.appendChild(oeffnen);
              li.appendChild(document.createTextNode(" · "));
            }
            li.appendChild(speichern(a.name, bytes, sicher ? a.mime.toLowerCase() : null));
          }
        } else if (a.uri) {
          li.appendChild(el("span", "erv-klein", " Verweis: " + a.uri));
        }
        al.appendChild(li);
      });
      blatt.appendChild(el("section", "erv-abschnitt", [el("h4", null, "Anlagen"), al]));
    }

    var v = r.verkaeufer || {};
    blatt.appendChild(el("footer", "erv-fuss", [
      dl([
        ["USt-IdNr.", v.ustid], ["Steuernummer", v.steuernr], ["Register", v.register], ["Rechtsform", v.zusatz],
        ["Ansprechpartner", v.kontakt], ["Telefon", v.telefon], ["E-Mail", v.mail], ["Elektronische Adresse", v.adresse]
      ])
    ]));

    var kopf = el("p", "erv-datei", dateiname ? "Geöffnet: " + dateiname : "");
    ausgabe.appendChild(kopf);
    ausgabe.appendChild(pruefung);
    ausgabe.appendChild(knoepfe);
    ausgabe.appendChild(blatt);
    ausgabe.hidden = false;
    feld.classList.add("erv--offen");
    melden("");
    pruefung.setAttribute("tabindex", "-1");
    pruefung.focus({ preventScroll: true });
    pruefung.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  /* ---------- Bedienung ---------- */

  async function oeffnen(datei) {
    if (!datei) return;
    if (datei.size > GRENZE) { melden("Die Datei ist größer als 30 MB. So groß ist keine Rechnung – bitte die richtige Datei wählen.", "fehler"); return; }
    melden("Lese " + datei.name + " …");
    try {
      var bytes = new Uint8Array(await datei.arrayBuffer());
      var r = await lesenDatei(bytes);
      zeigen(r, datei.name);
    } catch (f) {
      ausgabe.hidden = true;
      melden(f && f.message ? f.message : "Die Datei ließ sich nicht lesen.", "fehler");
    }
  }

  eingabe.addEventListener("change", function () { oeffnen(eingabe.files && eingabe.files[0]); });
  ["dragenter", "dragover"].forEach(function (n) {
    ablage.addEventListener(n, function (e) { e.preventDefault(); ablage.classList.add("erv-ablage--ziel"); });
  });
  ["dragleave", "drop"].forEach(function (n) {
    ablage.addEventListener(n, function () { ablage.classList.remove("erv-ablage--ziel"); });
  });
  ablage.addEventListener("drop", function (e) {
    e.preventDefault();
    oeffnen(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
  });
  async function laden(quelle, name) {
    melden("Lade " + name + " …");
    try {
      var antwort = await fetch(quelle);
      if (!antwort.ok) throw new Error();
      zeigen(await lesenDatei(new Uint8Array(await antwort.arrayBuffer())), name);
    } catch (f) { melden("Die Datei ließ sich nicht laden.", "fehler"); }
  }
  if (beispiel) beispiel.addEventListener("click", function () {
    laden(beispiel.getAttribute("data-quelle"), "Beispiel mit erfundenen Daten");
  });
  /* Knöpfe außerhalb des Feldes (Testdateien auf e-rechnung-testdateien.html): data-er-quelle nennt eine Datei dieser
     Website. Ohne Skript täten sie nichts, deshalb stehen sie verborgen in der Seite, und erst hier werden sie gezeigt. */
  Array.prototype.forEach.call(document.querySelectorAll("[data-er-quelle]"), function (knopf) {
    knopf.hidden = false;
    knopf.addEventListener("click", function () {
      laden(knopf.getAttribute("data-er-quelle"), knopf.getAttribute("data-er-name") || "Testdatei");
    });
  });
  window.addEventListener("afterprint", function () { document.documentElement.classList.remove("erv-druck"); });
  feld.classList.add("erv--bereit");
})();
