// Lern-App Konti. Reines JavaScript, keine Bibliotheken.
// Lernstand liegt nur im Browser (localStorage). Kein Konto, kein Server.
// Entscheidungen zu Ablauf und Oberfläche: anmerkungen-runde-2.md (20.12.2026).
//
// Kartenarten (Feld "art"): auswahl, erklaeren, gespraech, foto. Jede Karte hat drei Antwortoptionen.
// Abfrageform je Karte: zuerst Auswahl ("mc"), nach genug richtigen Tagen frei ("frei", umdrehen und
// selbst bewerten). Pro Karte zählt höchstens eine richtige Antwort am Tag, falsche zählen immer.
// Jede Karte hat mehrere Fragefassungen (frage + fragen); gezeigt wird eine andere als beim letzten Mal.
(function () {
  "use strict";

  var D = window.LERN_DATEN;
  var Z = window.ZEICHNUNGEN || {};
  var PRUEFEN = !!window.KONTI_PRUEFEN; // Prüfkopie: Anmerkungsfeld je Karte, siehe index.html der Prüfkopie
  var SCHLUESSEL = "konti-lernen-v1";
  var NOCHMAL_NACH = 6;                   // falsche Karte kommt nach so vielen anderen Karten wieder
  var SCHRIFTSTUFEN = [12, 14, 16, 18, 20]; // px, Stufe 3 ist normal
  var ABSTAND = [0, 1, 3, 7, 14, 30, 60]; // Tage bis zur nächsten Wiederholung je Kasten
  var SICHER_AB_TAGE = 2;                 // "sicher" = an mindestens zwei Tagen gewusst
  var KURZE_RUNDE = 5, SCHWERE_KARTEN = 5, SEKUNDEN_JE_KARTE = 20;
  var STUFEN = { 1: "Verstehen", 2: "Erklären", 3: "Gespräch" };

  var stand = laden();
  var sitzung = null;
  var letzte = null; // letzte Bewertung, für den Pfeil "↶" in der Kopfzeile (Rückgängig)
  var suchText = "", suchGruppe = "alle", offen = {};
  var spickGruppe = null;
  var ladeText = "";

  // ---------- Zeit ----------
  function zwei(n) { return (n < 10 ? "0" : "") + n; }
  function datum(d) { return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()); }
  function heute() { return datum(new Date()); }
  function tagePlus(n) { var d = new Date(); d.setDate(d.getDate() + n); return datum(d); }

  // ---------- Speicher ----------
  function leererStand() { return { karten: {}, angelegt: heute(), tag: { datum: heute(), gruppen: {} }, groesse: 3 }; }
  function laden() {
    var o = null;
    try { var roh = localStorage.getItem(SCHLUESSEL); if (roh) o = JSON.parse(roh); } catch (e) { /* ohne Speicher weiter */ }
    return aufraeumen(o);
  }
  // Ergänzt fehlende Felder, auch bei Lernständen aus der ersten Fassung.
  function aufraeumen(o) {
    if (!o || typeof o !== "object" || !o.karten || typeof o.karten !== "object") return leererStand();
    var leer = leererStand();
    Object.keys(leer).forEach(function (k) { if (o[k] === undefined) o[k] = leer[k]; });
    delete o.schrift; // alte Skala, gilt nicht mehr
    if (!SCHRIFTSTUFEN[o.groesse - 1]) o.groesse = 3;
    if (!o.tag || o.tag.datum !== heute()) o.tag = { datum: heute(), gruppen: {} };
    Object.keys(o.karten).forEach(function (id) {
      var e = o.karten[id];
      if (!e || typeof e !== "object") { delete o.karten[id]; return; }
      e.kasten = e.kasten || 0; e.gesehen = e.gesehen || 0; e.gewusst = e.gewusst || 0; e.nochmal = e.nochmal || 0;
      e.tage = e.tage || 0; e.jeFalsch = !!e.jeFalsch || e.nochmal > 0; e.frei = !!e.frei;
      if (!e.faellig) e.faellig = heute();
    });
    return o;
  }
  function speichern() {
    try { localStorage.setItem(SCHLUESSEL, JSON.stringify(stand)); return true; }
    catch (e) { return false; }
  }
  function eintrag(id) { return stand.karten[id] || null; }
  function istFaellig(k) { var e = eintrag(k.id); return !!e && e.faellig <= heute(); }
  function istNeu(k) { return !eintrag(k.id); }
  function istFrei(k) { var e = eintrag(k.id); return !!e && !!e.frei; }
  function istSicher(e) { return !!e && (e.frei || e.tage >= SICHER_AB_TAGE); }
  // Regeln A und B: Stufe 1 nach 2 richtigen Tagen frei, Stufe 2 und 3 nach 3. Wer einmal falsch lag, braucht immer 3.
  function brauchtTage(k, e) { return (e.jeFalsch || k.stufe > 1) ? 3 : 2; }

  // ---------- Daten ----------
  var gruppenMap = {}, kartenMap = {};
  D.gruppen.forEach(function (g, i) { g.reihe = i; gruppenMap[g.id] = g; });
  D.karten.forEach(function (k) { k.stufe = k.stufe || 1; kartenMap[k.id] = k; });

  function kartenDerGruppe(gid) { return D.karten.filter(function (k) { return !gid || k.gruppe === gid; }); }
  function zaehlen(gid, stufe) {
    var ks = kartenDerGruppe(gid).filter(function (k) { return !stufe || k.stufe === stufe; });
    var z = { gesamt: ks.length, neu: 0, arbeit: 0, sicher: 0, faellig: 0 };
    ks.forEach(function (k) {
      var e = eintrag(k.id);
      if (!e) { z.neu++; return; }
      if (istSicher(e)) z.sicher++; else z.arbeit++;
      if (e.faellig <= heute()) z.faellig++;
    });
    return z;
  }
  function mischen(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // Reihenfolge: nach Gruppe und Stufe, innerhalb davon gemischt.
  function ordnen(ks) {
    var toepfe = {};
    ks.forEach(function (k) { var s = gruppenMap[k.gruppe].reihe * 10 + k.stufe; (toepfe[s] = toepfe[s] || []).push(k); });
    return Object.keys(toepfe).map(Number).sort(function (a, b) { return a - b; })
      .reduce(function (acc, s) { return acc.concat(mischen(toepfe[s])); }, []);
  }
  function ids(ks) { return ks.map(function (k) { return k.id; }); }
  function tagesKarten(gid) {
    var ks = kartenDerGruppe(gid);
    return ordnen(ks.filter(istFaellig)).concat(ordnen(ks.filter(istNeu)));
  }
  // Oft falsch und noch nicht sicher. Wer sicher ist, fällt aus der Liste.
  function schwereKarten() {
    return D.karten.filter(function (k) { var e = eintrag(k.id); return e && e.nochmal > 0 && !istSicher(e); })
      .sort(function (a, b) { return eintrag(b.id).nochmal - eintrag(a.id).nochmal; }).slice(0, SCHWERE_KARTEN);
  }
  function minuten(n) { return Math.max(1, Math.round(n * SEKUNDEN_JE_KARTE / 60)); }
  function karten(n) { return n === 1 ? "1 Karte" : n + " Karten"; }
  function etwa(n) { var m = minuten(n); return karten(n) + ", etwa " + (m === 1 ? "eine Minute" : m + " Minuten"); }

  // ---------- Sitzung ----------
  // modus: "normal" (fällige und neue, Tagesstand wird gemerkt), "alle" (alles wiederholen), "kurz", "schwer"
  function sitzungStarten(gid, modus) {
    modus = modus || "normal";
    var schluessel = gid || "alle", liste = null, alt = null;
    if (modus === "normal") {
      alt = stand.tag.gruppen[schluessel];
      if (alt && alt.schlange && alt.schlange.length) {
        liste = alt.schlange.filter(function (id) {
          var e = eintrag(id); return kartenMap[id] && !(e && e.tagRichtig === heute());
        });
      }
      if (!liste || !liste.length) {
        alt = null; liste = ids(tagesKarten(gid));
        if (!liste.length) { modus = "alle"; liste = ids(ordnen(kartenDerGruppe(gid))); }
      }
    } else if (modus === "kurz") {
      liste = ids(tagesKarten(null));
      // Ist nichts (mehr) dran, füllt eine Mischung aus allen Gruppen auf, nicht immer der Überblick.
      if (liste.length < KURZE_RUNDE) liste = liste.concat(ids(mischen(D.karten)).filter(function (id) { return liste.indexOf(id) < 0; }));
      liste = liste.slice(0, KURZE_RUNDE);
    } else if (modus === "schwer") {
      liste = ids(schwereKarten());
    } else {
      liste = ids(ordnen(kartenDerGruppe(gid)));
    }
    sitzung = {
      schlange: liste, gesamt: alt ? alt.gesamt : liste.length, gruppe: gid || null, modus: modus,
      gewusst: alt ? alt.gewusst : {}, falsch: alt ? alt.falsch : {},
      umgedreht: false, wahl: null, optionen: null
    };
    letzte = null;
    tagSpeichern();
    if (location.hash === "#lernen") zeichnen(); else location.hash = "#lernen";
  }
  function tagSpeichern() {
    if (!sitzung || sitzung.modus !== "normal") return;
    var schluessel = sitzung.gruppe || "alle";
    if (sitzung.schlange.length) stand.tag.gruppen[schluessel] = { schlange: sitzung.schlange.slice(), gesamt: sitzung.gesamt, gewusst: sitzung.gewusst, falsch: sitzung.falsch };
    else delete stand.tag.gruppen[schluessel];
    speichern();
  }
  function angefangen(gid) {
    var a = stand.tag.gruppen[gid || "alle"];
    if (!a || !a.schlange) return null;
    var rest = a.schlange.filter(function (id) { var e = eintrag(id); return kartenMap[id] && !(e && e.tagRichtig === heute()); }).length;
    return rest ? { rest: rest, gesamt: a.gesamt } : null;
  }
  function kopie(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }
  function naechsteKarte() { sitzung.umgedreht = false; sitzung.wahl = null; sitzung.optionen = null; sitzung.fassung = null; }

  // Fragefassung: frage plus fragen. Gezeigt wird eine andere als beim letzten Mal; die Wahl bleibt, bis die Karte bewertet ist.
  function fassungen(k) { return [k.frage].concat(k.fragen || []); }
  function fassungWaehlen(k) {
    if (sitzung.fassung == null) {
      var n = fassungen(k).length, e = eintrag(k.id), alt = e && e.fassung != null ? e.fassung : -1;
      var moeglich = [];
      for (var i = 0; i < n; i++) if (i !== alt || n === 1) moeglich.push(i);
      sitzung.fassung = moeglich[Math.floor(Math.random() * moeglich.length)];
    }
    return sitzung.fassung;
  }
  // Gesprächskarten der Gruppe "Gespräch und Einwände" sind als Lage beschrieben ("Der Händler sagt: „…“ Was sagst du?").
  // Sie enthalten das Zitat schon selbst und bekommen darum keine zusätzlichen Anführungszeichen.
  function istLage(k) {
    return [k.frage].concat(k.fragen || [], k.frageFrei ? [k.frageFrei] : []).some(function (x) { return x.indexOf("„") >= 0; });
  }
  function frageText(k, frei) {
    var f = fassungWaehlen(k);
    if (f === 0 && frei && k.frageFrei) return k.frageFrei;
    return fassungen(k)[f] || k.frage;
  }

  function bewerten(gewusst, kennIch) {
    var id = sitzung.schlange[0], k = kartenMap[id];
    letzte = { id: id, eintrag: kopie(eintrag(id)), schlange: sitzung.schlange.slice(), gewusst: kopie(sitzung.gewusst), falsch: kopie(sitzung.falsch), zeit: Date.now() };
    var e = kopie(eintrag(id)) || { kasten: 0, gesehen: 0, gewusst: 0, nochmal: 0, tage: 0, jeFalsch: false, frei: false, faellig: heute() };
    sitzung.schlange.shift();
    e.gesehen++;
    e.fassung = fassungWaehlen(k);
    if (gewusst) {
      e.gewusst++;
      var zaehlt = e.tagRichtig !== heute();
      if (zaehlt) {
        e.tagRichtig = heute(); e.tage++;
        e.kasten = Math.min(e.kasten + 1, ABSTAND.length - 1);
        e.faellig = tagePlus(ABSTAND[e.kasten]);
        if (!e.frei && e.tage >= brauchtTage(k, e)) e.frei = true;
      }
      if (kennIch) { e.frei = true; e.kenn = true; } // Regel C
      sitzung.gewusst[id] = true;
    } else {
      e.nochmal++; e.jeFalsch = true; e.frei = false; e.kenn = false; e.tage = 0; e.kasten = 0;
      e.faellig = heute(); e.tagRichtig = null;
      sitzung.falsch[id] = true;
      // Kommt bald wieder, nicht erst am Ende einer langen Runde.
      sitzung.schlange.splice(Math.min(NOCHMAL_NACH, sitzung.schlange.length), 0, id);
    }
    e.zuletzt = new Date().toISOString();
    stand.karten[id] = e;
    speichern(); tagSpeichern();
    naechsteKarte();
    zeichnen();
  }
  function ueberspringen() {
    if (sitzung.schlange.length > 1) sitzung.schlange.push(sitzung.schlange.shift());
    naechsteKarte(); tagSpeichern(); zeichnen();
  }
  // Nimmt die letzte Bewertung zurück und zeigt die Karte noch einmal. Geht bis zur nächsten Bewertung.
  function rueckgaengig() {
    if (!letzte) return;
    if (letzte.eintrag) stand.karten[letzte.id] = letzte.eintrag; else delete stand.karten[letzte.id];
    sitzung.schlange = letzte.schlange; sitzung.gewusst = letzte.gewusst; sitzung.falsch = letzte.falsch;
    letzte = null;
    speichern(); tagSpeichern(); naechsteKarte(); zeichnen();
  }
  function naechsteGruppe(nach) {
    var start = nach ? gruppenMap[nach].reihe + 1 : 0;
    for (var i = start; i < D.gruppen.length; i++) {
      var z = zaehlen(D.gruppen[i].id);
      if (z.faellig + z.neu > 0) return D.gruppen[i];
    }
    return null;
  }

  // Bleibt die App über Mitternacht offen, gilt am Morgen der neue Tag: Tagesstand leeren, Runde beenden, Startseite.
  function tagPruefen() {
    if (stand.tag && stand.tag.datum === heute()) return false;
    stand = aufraeumen(stand); sitzung = null; letzte = null; speichern();
    if (location.hash && location.hash !== "#start") location.hash = "#start"; else zeichnen();
    return true;
  }

  // ---------- Anmerkungen (Prüfmodus) ----------
  // Notizen des Prüfers je Karte, nur auf diesem Gerät. "Teilen" oder "Kopieren" gibt alle als Text weiter.
  var ANMERKUNGEN = "konti-anmerkungen-v1";
  function anmerkungenLaden() { try { return JSON.parse(localStorage.getItem(ANMERKUNGEN)) || {}; } catch (e) { return {}; } }
  function anmerkungSetzen(id, text, fassung) {
    var a = anmerkungenLaden();
    if (text.trim()) a[id] = { text: text, fassung: fassung, zeit: heute() }; else delete a[id];
    try { localStorage.setItem(ANMERKUNGEN, JSON.stringify(a)); } catch (e) { /* ohne Speicher weiter */ }
  }
  function anmerkungenText() {
    var a = anmerkungenLaden(), zeilen = ["Anmerkungen Konti lernen, Prüfkopie, Kartenstand " + D.stand + ""];
    D.karten.forEach(function (k) {
      var n = a[k.id]; if (!n) return;
      var f = n.fassung != null ? fassungen(k)[n.fassung] : null;
      zeilen.push("", k.id + (f ? " (Fassung " + (n.fassung + 1) + ": „" + f + "“)" : "") + ":", n.text.trim());
    });
    return zeilen.join("\n");
  }
  // Feld unter der Karte. Speichert bei jeder Eingabe.
  function anmerkungFeld(k, fassung) {
    if (!PRUEFEN) return null;
    var a = anmerkungenLaden()[k.id];
    var feld = h("textarea", { class: "anmerkung", rows: "2", placeholder: "Anmerkung zu dieser Karte (nur für die Prüfung)", "aria-label": "Anmerkung zu Karte " + k.id });
    feld.value = a ? a.text : "";
    feld.addEventListener("input", function () { anmerkungSetzen(k.id, feld.value, fassung != null ? fassung : (a ? a.fassung : null)); });
    return h("div", { class: "pruefkasten" }, [h("div", { class: "unterschrift" }, ["Prüfung · " + k.id + (fassung != null ? " · Fassung " + (fassung + 1) + " von " + fassungen(k).length : "")]), feld]);
  }
  function anmerkungenKasten() {
    if (!PRUEFEN) return null;
    var n = Object.keys(anmerkungenLaden()).length;
    var meldung = h("span", { class: "meldung" });
    var knoepfe = [];
    if (navigator.share) knoepfe.push(h("button", { onclick: function () { navigator.share({ title: "Anmerkungen Konti lernen", text: anmerkungenText() }).catch(function () {}); } }, ["Teilen"]));
    knoepfe.push(h("button", { onclick: function () {
      var t = anmerkungenText(), fertig = function () { meldung.textContent = "Kopiert."; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(fertig, function () { meldung.textContent = "Kopieren ging nicht. Bitte „Teilen“ nutzen."; });
      else meldung.textContent = "Kopieren ging nicht. Bitte „Teilen“ nutzen.";
    } }, ["Kopieren"]));
    return h("div", { class: "pruefkasten start" }, [
      h("div", { class: "zeile" }, [h("b", null, ["Prüfkopie"]), h("span", null, [n === 1 ? "1 Anmerkung" : n + " Anmerkungen"])]),
      h("div", { class: "kleinzeile" }, knoepfe.concat([meldung])),
      h("p", { class: "hinweis" }, ["Unter jeder Karte gibt es ein Feld für Anmerkungen. „Teilen“ schickt alle Anmerkungen als Text, zum Beispiel in den Claude-Chat oder per E-Mail."])
    ]);
  }

  // ---------- Ansicht merken ----------
  // Nach dem Neuladen geht es an derselben Stelle weiter: Seite, Runde, Frage, Antwort, Scrollposition.
  var ANSICHT = "konti-ansicht-v1";
  function ansichtMerken() {
    try {
      localStorage.setItem(ANSICHT, JSON.stringify({ datum: heute(), hash: location.hash || "#start", sitzung: sitzung, letzte: letzte,
        suchText: suchText, suchGruppe: suchGruppe, offen: offen, spickGruppe: spickGruppe, scroll: window.scrollY }));
    } catch (e) { /* ohne Speicher weiter */ }
  }
  function ansichtHolen() {
    var a = null;
    try { a = JSON.parse(localStorage.getItem(ANSICHT)); } catch (e) { /* ohne Speicher weiter */ }
    if (!a || a.datum !== heute()) return 0; // am neuen Tag beginnt die App auf der Startseite
    suchText = a.suchText || ""; suchGruppe = a.suchGruppe || "alle"; offen = a.offen || {}; spickGruppe = a.spickGruppe || null;
    if (a.sitzung && a.sitzung.schlange && a.sitzung.schlange.every(function (id) { return !!kartenMap[id]; })) { sitzung = a.sitzung; letzte = a.letzte || null; }
    if (!location.hash && a.hash && history.replaceState) history.replaceState(null, "", a.hash);
    return (location.hash || "#start") === a.hash ? a.scroll || 0 : 0;
  }

  // ---------- Hilfen ----------
  var wurzel = document.getElementById("app");
  function h(tag, attrs, kinder) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") el.className = attrs[k];
      else if (k === "html") el.innerHTML = attrs[k];
      else if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), attrs[k]);
      else el.setAttribute(k, attrs[k]);
    });
    (kinder || []).forEach(function (c) {
      if (c == null || c === false) return;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }
  function anhaengen(el, kind) { if (kind) el.appendChild(kind); return el; }
  function kopf(titel, zurueck, rechts, anteil) {
    var kopfzeile = h("header", { class: "kopf" }, [
      h("div", { class: "kopfzeile" }, [
        zurueck ? h("button", { class: "zurueck", onclick: function () { location.hash = zurueck; }, "aria-label": "Zurück" }, ["‹ Zurück"]) : null,
        h("h1", null, [h("button", { class: "heim", "aria-label": titel + ", zur Startseite", onclick: function () {
          if (!location.hash || location.hash === "#start") window.scrollTo(0, 0); else location.hash = "#start";
        } }, [titel])]),
        rechts ? (typeof rechts === "string" ? h("span", { class: "zaehler" }, [rechts]) : rechts) : null
      ])
    ]);
    if (anteil != null) kopfzeile.appendChild(h("div", { class: "fortschritt" }, [h("div", { style: "width:" + Math.round(anteil * 100) + "%" })]));
    return kopfzeile;
  }
  function dialog(titel, text, knopf, rot, dann) {
    var deckel = h("div", { class: "deckel" });
    function zu() { deckel.remove(); }
    deckel.appendChild(h("div", { class: "dialog", role: "dialog" }, [
      h("h3", null, [titel]), text ? h("p", null, [text]) : null,
      h("div", { class: "dialogknoepfe" }, [
        h("button", { class: "abbrechen", onclick: zu }, ["Abbrechen"]),
        h("button", { class: rot ? "rot" : "blau", onclick: function () { zu(); dann(); } }, [knopf])
      ])
    ]));
    document.body.appendChild(deckel);
  }
  function produktZeile(k) {
    var p = D.produkte[k.produkt];
    if (!p) return null;
    return h("div", { class: "produkt" }, ["Konti-Produkt: ", h("a", { href: p.url, target: "_blank", rel: "noopener" }, [p.name + " ›"])]);
  }
  // Foto liegt auf der Konti-Website. Ohne Internet bleibt der Kasten leer, mit Hinweis.
  function fotoBox(k, ohneText) {
    var f = k.foto && D.fotos[k.foto];
    if (!f) return null;
    var box = h("figure", { class: "foto" });
    box.appendChild(h("img", { src: f.url, alt: ohneText ? "Konti-Foto" : f.text, onerror: function () {
      box.innerHTML = ""; box.appendChild(h("div", { class: "fotofehlt" }, ["Das Foto lädt gerade nicht. Vielleicht fehlt das Internet. Du kannst die Karte überspringen."]));
    } }));
    if (!ohneText) box.appendChild(h("figcaption", null, [f.text + ". Foto: Konti Hidroplast"]));
    return box;
  }
  // Kurzquelle: nur die erste Konti-Quelle, ohne Datum (Entscheidung 20.12.2026). Volle Quellen bleiben in karten.js.
  function quelleZeile(k) {
    var q = (k.quelle || []).map(function (id) { return D.quellen[id]; }).filter(Boolean);
    var konti = q.filter(function (x) { return /^(Konti|Broschüre|Katalog)/.test(x.kurz); });
    var erste = konti[0] || q[0];
    var text = erste ? erste.kurz : "allgemeines Fachwissen";
    if (k.quelleHinweis) text += " · teils Einschätzung";
    return h("div", { class: "quelle" }, ["Quelle: " + text]);
  }
  function rueckseite(k, ohneFoto) {
    var teile = [];
    if (k.art === "gespraech") {
      teile.push(h("div", { class: "unterschrift" }, ["So kannst du antworten"]));
      teile.push(h("p", { class: "antwort" }, [k.antwort]));
      if (k.rueckfrage) {
        teile.push(h("div", { class: "unterschrift" }, ["Rückfrage an den Kunden"]));
        teile.push(h("p", { class: "antwort rueckfrage" }, [k.rueckfrage]));
      }
    } else {
      teile.push(h("p", { class: "antwort" }, [k.antwort]));
    }
    if (!ohneFoto) teile.push(fotoBox(k));
    else if (k.foto && D.fotos[k.foto]) teile.push(h("div", { class: "quelle" }, [D.fotos[k.foto].text + ". Foto: Konti Hidroplast"]));
    if (k.bild && Z[k.bild]) teile.push(h("div", { class: "bild", html: Z[k.bild] }));
    if (k.merksatz) teile.push(h("div", { class: "merksatz" }, ["Merke: " + k.merksatz]));
    if (k.wozu) teile.push(h("div", { class: "wozu" }, ["Wozu im Gespräch: " + k.wozu]));
    (k.links || []).forEach(function (l) {
      teile.push(h("div", { class: "produkt" }, ["Website: ", h("a", { href: l[1], target: "_blank", rel: "noopener" }, [l[0] + " ›"])]));
    });
    teile.push(produktZeile(k));
    teile.push(quelleZeile(k));
    if (k.status === "annahme") teile.push(h("span", { class: "annahme" }, ["Einschätzung aus Recherche, nicht von Konti bestätigt"]));
    return teile;
  }
  function vorderseite(k, frei) {
    var g = gruppenMap[k.gruppe];
    var etiketten = [
      h("span", { class: "etikett", style: "background:" + g.farbe }, [g.name]),
      h("span", { class: "etikett stufe" }, ["Stufe " + k.stufe + " · " + STUFEN[k.stufe]])
    ];
    if (frei) etiketten.push(h("span", { class: "etikett frei" }, ["Ohne Auswahl"]));
    var teile = [h("div", { class: "etiketten" }, etiketten)];
    var frage = frageText(k, frei);
    if (k.art === "gespraech" && istLage(k)) {
      teile.push(h("div", { class: "unterschrift" }, ["Im Gespräch:"]));
      teile.push(h("p", { class: "frage" }, [frage]));
    } else if (k.art === "gespraech") {
      teile.push(h("div", { class: "unterschrift" }, ["Der Kunde sagt:"]));
      teile.push(h("p", { class: "frage sprech" }, ["„" + frage + "“"]));
    } else if (k.art === "foto") {
      teile.push(fotoBox(k, true));
      teile.push(h("p", { class: "frage" }, [frage]));
    } else {
      teile.push(h("p", { class: "frage" }, [frage]));
    }
    return teile;
  }
  function leiste(knoepfe) { return h("div", { class: "leiste" }, [h("div", { class: "aktionen" }, knoepfe)]); }
  function kleinzeile(knoepfe) { return h("div", { class: "kleinzeile" }, knoepfe); }
  function schriftAnwenden() { document.documentElement.style.fontSize = SCHRIFTSTUFEN[stand.groesse - 1] + "px"; }
  // Sitzt in der Kopfzeile. Die Kopfzeile hat feste Maße, so bleibt der Regler beim Ziehen an seinem Platz.
  function schriftRegler() {
    function setzen(v) {
      stand.groesse = Math.max(1, Math.min(SCHRIFTSTUFEN.length, v));
      regler.value = String(stand.groesse); speichern(); schriftAnwenden();
      minus.disabled = stand.groesse === 1; plus.disabled = stand.groesse === SCHRIFTSTUFEN.length;
    }
    var regler = h("input", { type: "range", min: "1", max: String(SCHRIFTSTUFEN.length), step: "1", "aria-label": "Schriftgröße", oninput: function () { setzen(Number(regler.value)); } });
    var minus = h("button", { type: "button", "aria-label": "Schrift kleiner", onclick: function () { setzen(stand.groesse - 1); } }, ["−"]);
    var plus = h("button", { type: "button", "aria-label": "Schrift größer", onclick: function () { setzen(stand.groesse + 1); } }, ["+"]);
    setzen(stand.groesse);
    return h("div", { class: "schriftwahl" }, [minus, regler, plus]);
  }

  // ---------- Startseite ----------
  function ansichtStart() {
    var z = zaehlen(null);
    var main = h("main");
    main.appendChild(h("p", { class: "hallo" }, ["Hallo Toni."]));
    var text = z.faellig > 0
      ? karten(z.faellig) + (z.faellig === 1 ? " ist" : " sind") + " heute dran" + (z.neu > 0 ? ", " + z.neu + (z.neu === 1 ? " ist neu." : " sind neu.") : ".")
      : (z.neu > 0 ? "Nichts zum Wiederholen. " + (z.neu === 1 ? "Eine neue Karte wartet." : z.neu + " neue Karten warten.") : "Alles erledigt. Morgen gibt es wieder etwas.");
    main.appendChild(h("p", { class: "untertitel" }, [text]));
    anhaengen(main, anmerkungenKasten());

    var weiter = angefangen(null), weiterGruppe = null;
    if (!weiter) D.gruppen.some(function (g) { var a = angefangen(g.id); if (a) { weiter = a; weiterGruppe = g; } return !!a; });
    if (weiter) {
      main.appendChild(h("button", { class: "grossknopf", onclick: function () { sitzungStarten(weiterGruppe ? weiterGruppe.id : null); } }, [
        weiterGruppe ? "Weiter: " + weiterGruppe.name : "Weiter lernen",
        h("small", null, ["Noch " + weiter.rest + " von " + weiter.gesamt + " Karten in dieser Runde, etwa " + minuten(weiter.rest) + (minuten(weiter.rest) === 1 ? " Minute." : " Minuten.")])
      ]));
    }
    var anzahl = z.faellig + z.neu;
    // "Jetzt lernen" entfällt, wenn die Runde über alle Gruppen schon angefangen ist (dann steht "Weiter lernen" oben).
    if (!(weiter && !weiterGruppe)) main.appendChild(h("button", { class: "grossknopf" + (weiter ? " zweit" : ""), onclick: function () { sitzungStarten(null, anzahl > 0 ? "normal" : "alle"); } }, [
      anzahl > 0 ? "Jetzt lernen" : "Alles wiederholen",
      h("small", null, [anzahl > 0 ? etwa(anzahl) + ". Du hörst auf, wann du willst." : "Zeigt alle Karten noch einmal."])
    ]));
    var schwer = schwereKarten();
    var reihe = [h("button", { class: "grossknopf zweit", onclick: function () { sitzungStarten(null, "kurz"); } }, ["Kurze Runde", h("small", null, [etwa(KURZE_RUNDE)])])];
    if (schwer.length) reihe.push(h("button", { class: "grossknopf zweit", onclick: function () { sitzungStarten(null, "schwer"); } }, ["Diese fallen dir schwer", h("small", null, [schwer.length === 1 ? "1 Karte, die oft falsch war" : schwer.length + " Karten, die oft falsch waren"])]));
    main.appendChild(h("div", { class: "zweier" }, reihe));
    main.appendChild(h("div", { class: "zweier" }, [
      h("button", { class: "grossknopf zweit", onclick: function () { location.hash = "#nachschlagen"; } }, ["Nachschlagen", h("small", null, ["Alle Karten"])]),
      h("button", { class: "grossknopf zweit", onclick: function () { location.hash = "#spickzettel"; } }, ["Spickzettel", h("small", null, ["Größen, Farben, Lieferform"])])
    ]));
    main.appendChild(h("h2", { class: "abschnitt" }, ["Fortschritt je Gruppe"]));
    D.gruppen.forEach(function (g) {
      var zg = zaehlen(g.id);
      if (zg.gesamt === 0) return;
      var a = angefangen(g.id);
      var stufen = [1, 2, 3].map(function (s) {
        var zs = zaehlen(g.id, s);
        if (!zs.gesamt) return null;
        return h("div", { class: "stufenzeile" }, [
          h("span", { class: "stufenname" }, [STUFEN[s]]),
          h("div", { class: "balken" }, [
            h("div", { class: "sicher", style: "width:" + Math.round(100 * zs.sicher / zs.gesamt) + "%" }),
            h("div", { class: "arbeit", style: "width:" + Math.round(100 * zs.arbeit / zs.gesamt) + "%" })
          ]),
          h("span", { class: "stufenzahl" }, [zs.sicher + "/" + zs.gesamt])
        ]);
      });
      var standText = a ? "Weiter, noch " + a.rest + " von " + a.gesamt : zg.sicher + " von " + zg.gesamt + " sicher" + (zg.faellig + zg.neu ? " · " + (zg.faellig + zg.neu) + " dran" : "");
      main.appendChild(h("button", { class: "gruppe" + (a ? " angefangen" : ""), onclick: function () { sitzungStarten(g.id); } }, [
        h("div", { class: "zeile" }, [h("span", { class: "name" }, [g.name]), h("span", { class: "stand" }, [standText])])
      ].concat(stufen)));
    });
    main.appendChild(h("div", { class: "legende" }, [
      h("span", { class: "l-sicher" }, ["sicher"]), h("span", { class: "l-arbeit" }, ["in Arbeit"]), h("span", null, ["neu"])
    ]));
    main.appendChild(h("p", { class: "hinweis" }, ["Sicher heißt: an mehreren Tagen gewusst. Auf eine Gruppe tippen lernt nur diese Gruppe."]));
    var speicherOk = speichern();
    main.appendChild(h("p", { class: "fuss" }, [
      "Stand der Karten: " + D.stand + " · " + D.karten.length + " Karten", h("br"),
      speicherOk ? "Dein Lernstand wird auf diesem Gerät gespeichert. Öffne die App immer über das gleiche Symbol." : "Achtung: Dieser Browser speichert nicht. Der Lernstand geht beim Schließen verloren.",
      h("br"),
      h("button", { onclick: function () { location.hash = "#sichern"; } }, ["Lernstand sichern oder laden"]), " · ",
      h("button", { onclick: zuruecksetzenFragen }, ["Lernstand löschen"])
    ]));
    return [kopf("Konti lernen", null, schriftRegler()), main];
  }
  function zuruecksetzenFragen() {
    dialog("Lernstand löschen?", "Alle Karten gelten dann wieder als neu. Das lässt sich nicht rückgängig machen.", "Löschen", true, function () {
      sitzung = null; letzte = null; stand = leererStand(); schriftAnwenden(); speichern(); zeichnen();
    });
  }

  // ---------- Lernen ----------
  function ansichtLernen() {
    if (!sitzung) { sitzungStarten(null); return null; }
    var titel = sitzung.gruppe ? gruppenMap[sitzung.gruppe].name
      : sitzung.modus === "kurz" ? "Kurze Runde" : sitzung.modus === "schwer" ? "Schwere Karten" : sitzung.modus === "alle" ? "Alles wiederholen" : "Lernen";
    var main = h("main", { class: "lernen" });
    var erledigt = sitzung.gesamt - sitzung.schlange.length;
    var zaehler = h("span", { class: "zaehler" }, [
      letzte ? h("button", { class: "rueck", onclick: rueckgaengig, "aria-label": "Letzte Bewertung zurücknehmen", title: "Letzte Karte zurück" }, ["↶"]) : null,
      erledigt + " / " + sitzung.gesamt
    ]);
    if (!sitzung.schlange.length) {
      var nGewusst = Object.keys(sitzung.gewusst).length, nFalsch = Object.keys(sitzung.falsch).length;
      var naechste = sitzung.modus === "normal" ? naechsteGruppe(sitzung.gruppe) : null;
      var box = h("div", { class: "fertig" }, [
        h("div", { class: "gross" }, ["Runde geschafft."]),
        h("div", { class: "bilanz" }, [
          h("div", null, [h("b", null, [String(nGewusst)]), " gewusst"]),
          h("div", null, [h("b", null, [String(nFalsch)]), nFalsch === 1 ? " kommt morgen noch einmal" : " kommen morgen noch einmal"])
        ])
      ]);
      if (naechste) box.appendChild(h("button", { class: "grossknopf", onclick: function () { sitzungStarten(naechste.id); } }, ["Nächste Gruppe: " + naechste.name, h("small", null, ["Weiter geht es gleich hier."])]));
      box.appendChild(h("button", { class: "grossknopf" + (naechste ? " zweit" : ""), onclick: function () { sitzung = null; location.hash = "#start"; } }, ["Zur Übersicht"]));
      main.appendChild(box);
      return [kopf(titel, "#start", zaehler, 1), main];
    }
    var k = kartenMap[sitzung.schlange[0]];
    var frei = istFrei(k);
    var karte = h("div", { class: "karte" }, vorderseite(k, frei));
    main.appendChild(karte);

    if (!frei) {
      // Auswahl: drei nummerierte Antworten, der erste Tipp zählt.
      if (!sitzung.optionen) sitzung.optionen = mischen(k.optionen.map(function (t, i) { return { t: t, i: i }; }));
      if (k.art === "gespraech") main.appendChild(h("div", { class: "unterschrift" }, ["Was antwortest du?"]));
      var liste = h("div", { class: "optionen" });
      var richtigNr = 0;
      sitzung.optionen.forEach(function (o, nr) {
        var cls = "option", zeichen = "";
        if (o.i === k.richtig) richtigNr = nr + 1;
        if (sitzung.wahl !== null) {
          if (o.i === k.richtig) { cls += " richtig"; zeichen = "✓"; }
          else if (o.i === sitzung.wahl) { cls += " falsch"; zeichen = "✕"; }
          else cls += " blass";
        }
        liste.appendChild(h("button", { class: cls, onclick: function () { if (sitzung.wahl === null) { sitzung.wahl = o.i; zeichnen(); } } }, [
          h("span", { class: "nr" }, [String(nr + 1)]), h("span", { class: "text" }, [o.t]), zeichen ? h("span", { class: "zeichen" }, [zeichen]) : null
        ]));
      });
      main.appendChild(liste);
      if (sitzung.wahl === null) {
        main.appendChild(kleinzeile([
          h("button", { onclick: function () { bewerten(true, true); } }, ["Kenn ich schon"]),
          h("button", { onclick: ueberspringen }, ["Überspringen"])
        ]));
      } else {
        var ok = sitzung.wahl === k.richtig;
        main.appendChild(h("div", { class: "ergebnis" }, [ok ? "Richtig." : "Richtig ist Antwort " + richtigNr + "."]));
        main.appendChild(h("div", { class: "karte" }, rueckseite(k, k.art === "foto")));
        anhaengen(main, anmerkungFeld(k, sitzung.fassung));
        main.appendChild(leiste([h("button", { class: "weiter", onclick: function () { bewerten(ok); } }, ["Weiter"])]));
      }
    } else {
      // Frei: umdrehen und selbst bewerten.
      if (!sitzung.umgedreht) {
        var umdrehen = function () { sitzung.umgedreht = true; zeichnen(); };
        karte.addEventListener("click", umdrehen);
        main.appendChild(kleinzeile([h("button", { onclick: ueberspringen }, ["Überspringen"])]));
        main.appendChild(leiste([h("button", { class: "zeigen", onclick: umdrehen }, ["Antwort zeigen"])]));
      } else {
        rueckseite(k, k.art === "foto").forEach(function (t) { if (t) karte.appendChild(t); });
        anhaengen(main, anmerkungFeld(k, sitzung.fassung));
        main.appendChild(leiste([
          h("button", { class: "nochmal", onclick: function () { bewerten(false); } }, ["Nicht gewusst", h("small", null, ["Kommt noch einmal"])]),
          h("button", { class: "gewusst", onclick: function () { bewerten(true); } }, ["Gewusst"])
        ]));
      }
    }
    return [kopf(titel, "#start", zaehler, erledigt / sitzung.gesamt), main];
  }

  // ---------- Nachschlagen ----------
  function gruppenChips(aktiv, setzen, mitAlle) {
    var chips = h("div", { class: "chips" });
    var liste = mitAlle ? [{ id: "alle", name: "Alle" }].concat(D.gruppen) : D.gruppen;
    liste.forEach(function (g) {
      if (g.id !== "alle" && mitAlle && zaehlen(g.id).gesamt === 0) return;
      if (!mitAlle && !(D.spickzettel && D.spickzettel[g.id])) return;
      chips.appendChild(h("button", { class: aktiv === g.id ? "aktiv" : "", onclick: function () { setzen(g.id); zeichnen(); } }, [g.name]));
    });
    return chips;
  }
  function ansichtNachschlagen() {
    var main = h("main");
    main.appendChild(h("input", { class: "suche", type: "search", placeholder: "Suchen, z. B. Muffe oder Ring", value: suchText,
      oninput: function (ev) { suchText = ev.target.value; listeNeu(); } }));
    main.appendChild(gruppenChips(suchGruppe, function (id) { suchGruppe = id; }, true));
    var liste = h("div", { id: "liste" });
    main.appendChild(liste);
    // Suche: jedes Wort muss vorkommen, Umlaute zählen auch ausgeschrieben ("draenage" findet "Dränage").
    function schlicht(s) { return (s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss"); }
    function listeNeu() {
      liste.innerHTML = "";
      var woerter = schlicht(suchText).split(/\s+/).filter(Boolean);
      var treffer = D.karten.filter(function (k) {
        if (suchGruppe !== "alle" && k.gruppe !== suchGruppe) return false;
        if (!woerter.length) return true;
        var text = schlicht([k.titel, k.frage, (k.fragen || []).join(" "), k.antwort, k.merksatz, k.wozu, k.rueckfrage, (k.optionen || []).join(" ")].join(" "));
        return woerter.every(function (w) { return text.indexOf(w) >= 0; });
      });
      if (!treffer.length) { liste.appendChild(h("p", { class: "leer" }, ["Nichts gefunden."])); return; }
      treffer.forEach(function (k) {
        var g = gruppenMap[k.gruppe];
        var e = h("div", { class: "eintrag" });
        var titel = k.titel || (k.art === "gespraech" && !istLage(k) ? "Kunde: „" + k.frage + "“" : k.frage);
        e.appendChild(h("button", { onclick: function () { offen[k.id] = !offen[k.id]; listeNeu(); } }, [
          h("span", { class: "punkt", style: "background:" + g.farbe }), titel
        ]));
        if (offen[k.id]) {
          var inhalt = h("div", { class: "inhalt" });
          if (k.art === "auswahl") inhalt.appendChild(h("p", { class: "antwort" }, ["Richtig: " + k.optionen[k.richtig]]));
          rueckseite(k).forEach(function (t) { if (t) inhalt.appendChild(t); });
          if (PRUEFEN && k.fragen) inhalt.appendChild(h("div", { class: "quelle" }, ["Weitere Fassungen: " + k.fragen.map(function (f, i) { return (i + 2) + ". „" + f + "“"; }).join(" ")]));
          anhaengen(inhalt, anmerkungFeld(k, null));
          e.appendChild(inhalt);
        }
        liste.appendChild(e);
      });
    }
    listeNeu();
    return [kopf("Nachschlagen", "#start", D.karten.length + " Karten"), main];
  }

  // ---------- Spickzettel ----------
  function ansichtSpickzettel() {
    var main = h("main");
    var S = D.spickzettel || {};
    var liste = Object.keys(S);
    if (!liste.length) { main.appendChild(h("p", { class: "leer" }, ["Noch kein Spickzettel."])); return [kopf("Spickzettel", "#start"), main]; }
    if (!spickGruppe || !S[spickGruppe]) spickGruppe = liste[0];
    main.appendChild(gruppenChips(spickGruppe, function (id) { spickGruppe = id; }, false));
    S[spickGruppe].forEach(function (tafel) {
      var box = h("div", { class: "tafel" }, [h("h3", null, [tafel.titel])]);
      if (tafel.zeilen) {
        var tb = h("table");
        tafel.zeilen.forEach(function (z) { tb.appendChild(h("tr", null, [h("th", null, [z[0]]), h("td", null, [z[1]])])); });
        box.appendChild(tb);
      }
      if (tafel.text) box.appendChild(h("p", { class: "tafeltext" }, [tafel.text]));
      if (tafel.quelle) box.appendChild(h("div", { class: "quelle" }, ["Quelle: " + tafel.quelle]));
      main.appendChild(box);
    });
    return [kopf("Spickzettel", "#start"), main];
  }

  // ---------- Lernstand sichern und laden ----------
  function lernstandCode() {
    var daten = { karten: stand.karten, angelegt: stand.angelegt, stand: heute() };
    return "KONTI1." + btoa(unescape(encodeURIComponent(JSON.stringify(daten))));
  }
  function codeLesen(text) {
    var t = (text || "").replace(/\s+/g, "");
    if (t.indexOf("KONTI1.") !== 0) return null;
    try { var o = JSON.parse(decodeURIComponent(escape(atob(t.slice(7))))); return o && o.karten && typeof o.karten === "object" ? o : null; }
    catch (e) { return null; }
  }
  function ansichtSichern() {
    var main = h("main");
    var code = lernstandCode();
    var feld = h("textarea", { class: "codefeld", readonly: "readonly", rows: "4" }); feld.value = code;
    var meldung = h("p", { class: "meldung" });
    var knoepfe = [h("button", { class: "grossknopf zweit", onclick: function () {
      feld.select();
      var fertig = function () { meldung.textContent = "Kopiert. Schick den Code zum Beispiel an dich selbst per E-Mail."; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(fertig, function () { document.execCommand("copy"); fertig(); });
      else { document.execCommand("copy"); fertig(); }
    } }, ["Code kopieren"])];
    if (navigator.share) knoepfe.push(h("button", { class: "grossknopf zweit", onclick: function () { navigator.share({ title: "Konti lernen: Lernstand", text: code }).catch(function () {}); } }, ["Teilen"]));
    main.appendChild(h("h2", { class: "abschnitt" }, ["Lernstand sichern"]));
    main.appendChild(h("p", null, ["Dieser Code enthält deinen ganzen Lernstand (" + Object.keys(stand.karten).length + " Karten). Kopiere ihn und bewahre ihn auf, zum Beispiel in einer E-Mail an dich selbst."]));
    main.appendChild(feld);
    main.appendChild(h("div", { class: "zweier" }, knoepfe));
    main.appendChild(meldung);

    var eingabe = h("textarea", { class: "codefeld", rows: "4", placeholder: "Code hier einfügen" }); eingabe.value = ladeText;
    eingabe.addEventListener("input", function () { ladeText = eingabe.value; });
    var meldung2 = h("p", { class: "meldung" });
    main.appendChild(h("h2", { class: "abschnitt" }, ["Lernstand laden"]));
    main.appendChild(h("p", null, ["Füge hier einen gesicherten Code ein. Der Lernstand auf diesem Gerät wird dann ersetzt."]));
    main.appendChild(eingabe);
    main.appendChild(h("button", { class: "grossknopf", onclick: function () {
      var o = codeLesen(eingabe.value);
      if (!o) { meldung2.textContent = "Das ist kein gültiger Code. Bitte den ganzen Code einfügen, er beginnt mit KONTI1."; return; }
      dialog("Lernstand ersetzen?", "Der Code enthält " + Object.keys(o.karten).length + " Karten" + (o.stand ? ", gesichert am " + o.stand.split("-").reverse().join(".") : "") + ". Der aktuelle Lernstand auf diesem Gerät wird überschrieben.", "Laden", false, function () {
        sitzung = null; letzte = null;
        var neu = leererStand(); neu.karten = o.karten; neu.angelegt = o.angelegt || neu.angelegt; neu.groesse = stand.groesse;
        stand = aufraeumen(neu); ladeText = ""; speichern(); location.hash = "#start";
      });
    } }, ["Lernstand laden"]));
    main.appendChild(meldung2);
    return [kopf("Lernstand sichern", "#start"), main];
  }

  function zeichnen() {
    if (tagPruefen()) return;
    var hash = location.hash || "#start", teile;
    if (hash === "#lernen") teile = ansichtLernen();
    else if (hash === "#nachschlagen") teile = ansichtNachschlagen();
    else if (hash === "#spickzettel") teile = ansichtSpickzettel();
    else if (hash === "#sichern") teile = ansichtSichern();
    else teile = ansichtStart();
    if (!teile) return;
    wurzel.innerHTML = "";
    teile.forEach(function (t) { wurzel.appendChild(t); });
    window.scrollTo(0, 0);
    // Nach der Antwort soll der Weiter-Knopf nichts verdecken.
    var ergebnis = wurzel.querySelector(".ergebnis"), unten = wurzel.querySelector(".leiste");
    if (ergebnis && unten) {
      var fehlt = ergebnis.getBoundingClientRect().bottom + 8 - unten.getBoundingClientRect().top;
      if (fehlt > 0) window.scrollBy(0, fehlt);
    }
    ansichtMerken();
  }
  schriftAnwenden();
  // Bittet den Browser, den Lernstand nicht automatisch aufzuräumen.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  // Offline: Der Service Worker legt die App-Dateien im Browser ab. Konti-Fotos brauchen weiter Internet.
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(function () {});
  window.addEventListener("hashchange", zeichnen);
  window.addEventListener("pagehide", ansichtMerken);
  document.addEventListener("visibilitychange", function () { if (document.hidden) ansichtMerken(); else tagPruefen(); });
  window.addEventListener("focus", tagPruefen);
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  var gemerkt = ansichtHolen();
  zeichnen();
  if (gemerkt) window.scrollTo(0, gemerkt);
})();
