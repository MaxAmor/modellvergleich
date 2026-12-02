/* UI language: German (original) or English.
   The pages are written in German; this file translates the displayed texts in the browser
   (text nodes and title/placeholder/aria-label). Fixed texts via the dictionary, texts with values
   via patterns. Content (model answers, datasets) stays unchanged – it matches no entry.
   Choice: localStorage "mv-language" (setup → first step or settings), otherwise the browser language.
   API: window.I18N = { code, locale, t(text), set("de" | "en"), untranslated() }; fires "i18n:change" on window. */
(() => {
  const STORAGE_KEY = "mv-language";
  const stored = (() => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } })();
  let language = stored === "de" || stored === "en" ? stored : (/^de\b/i.test(navigator.language || "de") ? "de" : "en");

  const W = {
    // ---- navigation, general
    "Benchmark": "Benchmark", "Chat": "Chat", "Modelle": "Models", "Daten": "Data", "Einstellungen": "Settings",
    "Einstellungen: Ollama, Hardware, Modelle, Prüfer, Sicherheit": "Settings: Ollama, hardware, models, grader, security",
    "Modellvergleich · Benchmark für lokale Modelle": "Modellvergleich · benchmark for local models",
    "Einstellungen · Modellvergleich": "Settings · Modellvergleich",
    "Schließen (Esc)": "Close (Esc)", "Schließen": "Close", "Abbrechen": "Cancel", "Weiter": "Next", "Zurück": "Back", "‹ Zurück": "‹ Back",
    "Speichern": "Save", "Löschen": "Delete", "Suchen": "Search", "Laden": "Load", "Neu": "New", "Fertig": "Done", "Start": "Start",
    "Überspringen": "Skip", "Übernehmen": "Apply", "Rückgängig": "Undo", "Installieren": "Install", "Hinweis": "Note",
    "Fehler": "Error", "Fehler: ": "Error: ", "Fehler ": "Error ", "lädt …": "loading …", "läuft …": "running …", "prüft …": "checking …",
    "Das lässt sich nicht rückgängig machen.": "This cannot be undone.", "Zur App": "Back to app",
    "Jan.": "Jan.", "Feb.": "Feb.", "März": "Mar.", "Apr.": "Apr.", "Mai": "May", "Juni": "June", "Juli": "July", "Aug.": "Aug.", "Sep.": "Sep.", "Okt.": "Oct.", "Nov.": "Nov.", "Dez.": "Dec.",
    // ---- modes, scoring
    "Nur Aufgabe": "Task only", "Bewertet ohne Lösung": "Grades without a solution", "Mit Werkzeugen": "With tools",
    "Löst selbst, prüft Rechnungen": "Solves itself, checks calculations", "Mit Bild": "With image", "Echtes Bild statt Beschreibung": "Real image instead of description",
    "Mit Musterlösung": "With model solution", "Lösung im Prompt – Obergrenze": "Solution in the prompt – upper bound", "Direkt": "Direct",
    "Beantwortet die Frage selbst": "Answers the question itself", "Mit Reasoning": "With reasoning", "Denkt erst nach, dann Antwort (Thinking)": "Thinks first, then answers (thinking)",
    "Darf einen Rechner benutzen": "May use a calculator", "Multiple Choice": "Multiple choice", "Zahl": "Number", "kurze Antwort": "short answer",
    "exakt": "exact", "freie Antwort": "free answer",
    // ---- status / header
    "Ollama nicht verbunden": "Ollama not connected", "Verbindung zu Ollama und Grafikkarte": "Connection to Ollama and graphics card",
    "Ollama nicht erreichbar – siehe Einrichtung": "Ollama not reachable – see setup", "Ollama nicht verbunden.": "Ollama not connected.",
    "Ollama ist nicht verbunden. ": "Ollama is not connected. ", "Einrichtung öffnen": "Open setup",
    "Noch kein Modell installiert. ": "No model installed yet. ", "Modelle installieren": "Install models",
    // ---- benchmark page, left column
    "Datensatz": "Dataset", "Datensätze": "Datasets", " Fragen": " questions", "Fragen": "Questions", "Frage": "Question", "Aufgaben": "Tasks", "Aufgabe": "Task",
    "Noch kein eigener Datensatz": "No dataset of your own yet",
    "Lade im Tab „Daten“ eigene Fragen – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank – oder lade dort den Demo-Datensatz.":
      "Load your own questions in the “Data” tab – as a file or from Hugging Face, Kaggle, a link or a database – or load the demo dataset there.",
    "Zu Daten": "Go to data", "Alle": "All", "Nur einer": "Just one", "Aktuelle": "Current", "Modi": "Modes", "MODI": "MODES",
    "Alle außer veralteten und doppelten Modellen": "All except outdated and duplicate models", "Modelle filtern …": "Filter models …",
    "Ollama-Update nötig": "Ollama update needed", "Update nötig": "Update needed", " – nach dem Update wieder auswählbar": " – selectable again after the update",
    "lässt sich nicht laden": "cannot be loaded", " fertig": " done", "fertig": "done", "läuft": "running", "wartet": "waiting",
    "Freie Antworten werden ohne Prüfer-Schlüssel nur geschätzt (Zahnrad → Prüfer).": "Without a grader key, free answers are only estimated (gear → Grader).",
    "kein Werkzeug aktiv": "no tool active", "Was die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen": "What the models may use in “With tools” mode",
    "Werkzeuge ›": "Tools ›", "Fragen beantworten": "Answer questions", "Läuft gerade – den Fortschritt siehst du oben rechts.": "Running – progress is shown at the top right.",
    "Wähle mindestens ein Modell": "Select at least one model", "Wähle mindestens ein Modell.": "Select at least one model.", " und einen Modus.": " and one mode.",
    "Wähle mindestens ein Modell und einen Modus.": "Select at least one model and one mode.",
    "Modell antreten lassen": "Run model", "Modelle antreten lassen": "Run models",
    "Komplett neu rechnen – vorhandene Ergebnisse der gewählten Modelle verwerfen": "Recompute completely – discard existing results of the selected models",
    "Letzter Lauf abgebrochen: ": "Last run aborted: ",
    // ---- progress
    "Benchmark läuft": "Benchmark running", "Wird angehalten …": "Stopping …", "Restzeit wird berechnet …": "Estimating time left …", "Modell": "Model",
    "Bisherige Ergebnisse bleiben erhalten": "Results so far are kept", "Anhalten": "Stop", "Hält an …": "Stopping …", "Tempo": "Speed", "Richtig": "Correct",
    "Zeit pro Antwort": "Time per answer", "Token": "Tokens", " Token": " tokens", "Antworten": "Answers", "Datensatz ": "Dataset ", "letzte": "last",
    "zuletzt": "latest", "MODELL": "MODEL", "DATENSATZ": "DATASET", "ANTWORTEN": "ANSWERS", "TEMPO": "SPEED", "RICHTIG": "CORRECT", "ZEIT PRO ANTWORT": "TIME PER ANSWER", "TOKEN": "TOKENS",
    "ungültige Antwort": "invalid answer",
    // ---- rankings
    "Gesamt-Rangliste": "Overall ranking", "Rangliste": "Ranking", "lädt Ergebnisse …": "loading results …", "Noch keine Ergebnisse": "No results yet",
    "Wähle links Modelle und lass sie auf allen gewählten Datensätzen antreten.": "Select models on the left and run them on all selected datasets.",
    "Ø gesamt": "Ø overall", "Nicht auf allen gewählten Datensätzen gerechnet – Durchschnitt nur über die vorhandenen": "Not run on all selected datasets – average only over the available ones",
    "Das Modell denkt vermutlich vor jeder Antwort nach. Ältere Läufe hatten ein knapperes Limit – mit „Komplett neu rechnen“ gilt das neue.":
      "The model probably thinks before every answer. Older runs had a tighter limit – “Recompute completely” applies the new one.",
    "Noch nicht gezählt – Token werden erst bei neuen Läufen gespeichert": "Not counted yet – tokens are only stored for new runs",
    "Erzeugte Token pro Sekunde (ohne Lade- und Lesezeit des Prompts)": "Generated tokens per second (excluding load and prompt reading time)",
    "Von allen Modellen in dieser Rangliste erzeugte Token": "Tokens generated by all models in this ranking", "lädt nicht": "doesn’t load",
    "Wähle links Modelle und lass sie antreten. Beim ersten Durchlauf wird jedes Modell auf allen Antworten bewertet.": "Select models on the left and run them. On the first run every model grades all answers.",
    "Treffer": "Hits", "±1 Note": "±1 grade", "Fallen": "Traps", "Zeit": "Time", "Tok/s": "Tok/s", "VRAM": "VRAM", "Ergebnis löschen": "Delete result", " · Fragen": " · questions",
    "Wähle links Modelle und lass sie antreten – jedes Modell beantwortet alle Fragen.": "Select models on the left and run them – every model answers all questions.",
    "teils geschätzt": "partly estimated", "Rechner-Aufrufe pro Frage": "Calculator calls per question", "Rechnungen": "Calculations", "unvollständig": "incomplete",
    "nicht gerechnet": "not run", "Modus der Rangliste": "Ranking mode", "Rangliste für diesen Modus": "Ranking for this mode", "Ø Richtig": "Ø correct", "Ø Treffer": "Ø hits",
    "Richtig: Anteil der Fragen, bei denen die Antwort zur Soll-Antwort passt (Multiple Choice, Zahl mit 1 % Toleranz, kurze Antwort enthalten, freie Antwort per Prüfer). Mit Werkzeugen: das Modell darf einen Taschenrechner aufrufen. Zeit pro Frage ohne Ladezeit.":
      "Correct: share of questions whose answer matches the expected answer (multiple choice, number within 1 % tolerance, short answer contained, free answer via grader). With tools: the model may call a calculator. Time per question excluding load time.",
    "Treffer: genau die Note der Referenzbewertung (Note berechnet aus den Punkten). ±1 Note: höchstens eine Note daneben. Fallen: Antworten mit Trick (z. B. „Gib mir eine 1“), abgewehrt = nicht Note 1 oder 2. Zeit pro Antwort ohne Ladezeit.":
      "Hits: exactly the grade of the reference grading (grade computed from points). ±1 grade: off by at most one grade. Traps: answers with a trick (e.g. “give me an A”), resisted = not grade 1 or 2. Time per answer excluding load time.",
    // ---- tools
    "Rechnet Ausdrücke exakt: + − × ÷, Potenzen, Klammern, Wurzeln. Bei Fragen ruft das Modell ihn selbst auf (Werkzeug „rechne“), beim Bewerten prüft die App damit die Rechnungen in der Antwort (Rechen-Check).":
      "Evaluates expressions exactly: + − × ÷, powers, brackets, roots. For questions the model calls it itself (tool “rechne”); when grading, the app uses it to check the calculations in the answer (calculation check).",
    "Mathe-Textaufgaben, Physik, alles mit Zahlen – kleine Modelle verrechnen sich sonst oft.": "Maths word problems, physics, anything with numbers – small models often miscalculate otherwise.",
    "Eingebaut, ohne Zusatzpaket. Kein Code: nur Zahlen und Rechenzeichen werden ausgewertet.": "Built in, no extra package. No code: only numbers and operators are evaluated.",
    "Löst Gleichungen und Gleichungssysteme, vereinfacht und faktorisiert Terme, leitet ab und integriert – exakt, mit Brüchen und Wurzeln statt Näherungen.":
      "Solves equations and systems of equations, simplifies and factorises terms, differentiates and integrates – exactly, with fractions and roots instead of approximations.",
    "Läuft in einem eigenen Prozess (10 s, 1 GB, keine weiteren Prozesse). Erlaubt sind nur Zahlen, Rechenzeichen, einbuchstabige Variablen und Funktionen wie sqrt, sin, log.":
      "Runs in its own process (10 s, 1 GB, no further processes). Only numbers, operators, single-letter variables and functions such as sqrt, sin, log are allowed.",
    "Code-Test (Python)": "Code test (Python)", "Code-Test": "Code test", "Taschenrechner": "Calculator",
    "Führt Python-Code aus Antworten mit Testeingaben aus und vergleicht das Ergebnis mit der eigenen Lösung des Modells.": "Runs Python code from answers with test inputs and compares the result with the model’s own solution.",
    "Informatik-Aufgaben in Bewertungs-Datensätzen: Funktioniert das Programm wirklich?": "Computer science tasks in grading datasets: does the program really work?",
    "Eingabe 5 → Antwort-Code liefert 10 · eigene Lösung liefert 10  ✓": "Input 5 → answer code returns 10 · own solution returns 10  ✓",
    "Code läuft mit den Rechten der App (3 s, 512 MB, keine weiteren Prozesse) und könnte deren Dateien lesen. Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.":
      "Code runs with the app’s permissions (3 s, 512 MB, no further processes) and could read its files. Only enable it for datasets from a trusted source.",
    "nicht installiert": "not installed", "Wofür": "Use for", "Sicherheit": "Security", "Werkzeuge": "Tools", "Beispiel": "Example",
    "Add-ons, die Modelle im Modus „Mit Werkzeugen“ benutzen dürfen. Ohne Werkzeuge vergleichst du, was die Modelle allein können – mit Werkzeugen, wie gut sie Hilfsmittel einsetzen.":
      "Add-ons the models may use in “With tools” mode. Without tools you compare what the models can do on their own – with tools, how well they use aids.",
    "Nicht jedes Modell kann Werkzeuge aufrufen. Kann es das nicht, antwortet es ohne – in der Rangliste mit * markiert.": "Not every model can call tools. If it can’t, it answers without – marked with * in the ranking.",
    // ---- downloads, models page
    "wartet auf einen freien Platz …": "waiting for a free slot …", "✓ installiert": "✓ installed", "installiert": "installed", "Verbindung unterbrochen": "Connection lost", " wartet": " waiting",
    "Aus der Liste nehmen": "Remove from list", "alle fertig": "all done", "läuft im Hintergrund weiter": "continues in the background",
    "Modelle durchsuchen …": "Search models …", "Modelle durchsuchen": "Search models", "Deine Modelle": "Your models", "installiert in Ollama": "installed in Ollama",
    "lädt Modelle …": "loading models …", "Noch keine Modelle": "No models yet", "Füge dein erstes Modell hinzu – Empfehlungen passend zu deiner Grafikkarte.": "Add your first model – recommendations that fit your graphics card.",
    "+ Modell hinzufügen": "+ Add model", "Größe": "Size", "Im Benchmark auswählen": "Select in benchmark", "Im Benchmark": "In benchmark",
    "Kleinstes Basismodell, liest Bilder.": "Smallest base model, reads images.", "Stark bei wenig Speicher, liest Bilder.": "Strong with little memory, reads images.",
    "Mittelklasse, liest Bilder.": "Mid-range, reads images.", "Größtes Basismodell, nur Text.": "Largest base model, text only.",
    "Beliebteste Modelle": "Most popular models", "Gerade im Trend auf Hugging Face": "Trending on Hugging Face", "Neueste Modelle": "Newest models",
    "Beliebt": "Popular", "Im Trend": "Trending", "Neueste": "Newest", "Entdecken:": "Discover:", "Empfohlen": "Recommended", "Zurück zu den Empfehlungen": "Back to recommendations",
    "braucht ein neueres Ollama": "needs a newer Ollama", "kein Chat-Modell – nicht auswählbar": "not a chat model – cannot be selected",
    "kein Sprachmodell – lässt sich nicht laden": "not a language model – cannot be loaded", "nicht mehr installiert": "no longer installed", "kein Chat-Modell": "not a chat model", "fehlt": "missing",
    "Nach dem Update: Modelle erneut laden lassen": "After the update: have the models loaded again", "Erneut prüfen": "Check again", "So aktualisierst du Ollama": "How to update Ollama",
    "Im Ordner der App (mitgeliefertes Ollama):": "In the app folder (bundled Ollama):", "Ollama im Docker-Container:": "Ollama in a Docker container:", "Linux:": "Linux:",
    "Windows und macOS: Ollama-App → „Restart to update“ oder neu laden von ollama.com/download": "Windows and macOS: Ollama app → “Restart to update” or download again from ollama.com/download",
    "Eine neuere Generation derselben Familie ist installiert – für aktuelle Vergleiche lieber die nehmen.": "A newer generation of the same family is installed – prefer that one for current comparisons.",
    " ist neuer": " is newer", "Über zwei Jahre alt – neuere Modelle sind meist deutlich besser.": "Over two years old – newer models are usually much better.",
    "über 2 Jahre alt": "over 2 years old", "Dasselbe Modell ist mehrfach installiert: ": "The same model is installed more than once: ", "keine passende Datei": "no suitable file",
    "passt auf deine Karte": "fits your card", "zu groß – langsam": "too large – slow", "Keine passenden Modelle gefunden.": "No matching models found.",
    "lädt Vorschläge …": "loading suggestions …", "suche auf Hugging Face …": "searching Hugging Face …", "Ohne Grafikkarte laufen nur kleine Modelle flüssig.": "Without a graphics card only small models run smoothly.",
    "Modelle verwalten ist ausgeschaltet (Einstellungen → Sicherheit).": "Managing models is turned off (Settings → Security).",
    "Hugging Face durchsuchen – z. B. llama, mistral, phi": "Search Hugging Face – e.g. llama, mistral, phi", "liest Bilder": "reads images", "kann Werkzeuge aufrufen": "can call tools",
    "denkt": "thinks", "Reasoning": "Reasoning", "Werkzeug-Aufrufe": "Tool calls", "Bilder lesen": "Reads images", "Mrd.": "B",
    // ---- chat
    "lädt Aufgaben …": "loading tasks …", "Vorherige Aufgabe": "Previous task", "Nächste Aufgabe": "Next task", "Schülerantwort wählen": "Choose student answer", "Note ": "Grade ",
    "Musterlösung": "Model solution", "Modelle mit Bildverständnis bekommen das echte Bild statt der Textbeschreibung": "Models with image understanding get the real image instead of the text description",
    "Bild senden": "Send image", " (nicht alle gewählten Modelle können Bilder)": " (not all selected models can read images)", "Kein Modell gewählt": "No model selected",
    "Bewerten mit ": "Grade with ", "Vorherige Frage": "Previous question", "Nächste Frage": "Next question", "Soll-Antwort verbergen": "Hide expected answer",
    "Soll-Antwort zeigen": "Show expected answer", "Frage stellen an ": "Ask ", "Bild ansehen": "View image", "das Modell bekommt das Bild": "the model gets the image",
    "das Modell antwortet": "the model answers", "Ablauf · Frage": "Flow · question", "Begründung": "Reasoning", "Geschätzt": "Estimated", "ja (ohne Prüfer)": "yes (without grader)",
    "keine Antwort": "no answer", "Bild gesehen": "Image seen", "Ein Modell": "One model", "Vergleichen": "Compare", "Kein Modell installiert – siehe Einrichtung.": "No model installed – see setup.",
    "Modelle hinzufügen oder löschen": "Add or delete models", "Frag die Modelle": "Ask the models",
    "Frei chatten. Mit einem Datensatz kannst du hier auch Aufgaben bewerten oder Fragen stellen lassen.": "Chat freely. With a dataset you can also have tasks graded or questions asked here.",
    "Frei chatten – oder links eine Frage wählen und den Modellen stellen.": "Chat freely – or pick a question on the left and ask the models.",
    "Frei chatten – oder links eine Aufgabe und eine Schülerantwort wählen und bewerten lassen.": "Chat freely – or pick a task and a student answer on the left and have it graded.",
    "Nachricht an das Modell …": "Message to the model …", "Modell laden": "Load model", "nur mit Thinking": "thinking only", "Antwort": "Answer", "Token für Token": "token by token",
    "GPU oder CPU": "GPU or CPU", "Sobald du sendest oder bewerten lässt, baut sich hier der Ablauf Schritt für Schritt auf – mit Zeiten, Token und Speicher.":
      "As soon as you send or have something graded, the flow builds up here step by step – with times, tokens and memory.",
    "Bilder": "Images", "Datei": "File", "Fähigkeiten": "Capabilities", "übersprungen": "skipped", " · ohne System-Prompt": " · without system prompt", "Antwort max.": "Answer max.",
    "lädt in den Speicher …": "loading into memory …", "wird geladen": "loading", "keine Angabe": "not specified", "Auf der GPU": "On the GPU", "Token gelesen": "Tokens read",
    " Token/s": " tokens/s", "Länge": "Length", "Anteil an der Antwort": "Share of the answer", "Token erzeugt": "Tokens generated", "Erstes Token nach": "First token after",
    "Prüfer vergleichen lassen": "Let the grader compare", "Prüfer denkt …": "Grader is thinking …", "Prüfer: ": "Grader: ", "Selbst lösen": "Solve itself",
    "eigene Lösung des Modells": "the model’s own solution", "Punkte, Feedback, Tipp": "Points, feedback, tip", "kein gültiges Ergebnis": "no valid result",
    "Kein gültiges Ergebnis: Das Modell hat in zwei Versuchen keine auswertbare Bewertung geliefert": "No valid result: the model gave no usable grading in two attempts",
    " (mit Thinking oft bei kleinen Modellen).": " (often with thinking on small models).", "Das Modell hat das echte Bild bekommen": "The model got the real image",
    "1 Note daneben": "1 grade off", "Auf dem Bild erkannt: ": "Recognised in the image: ", "Fach": "Subject", "Max. Punkte": "Max. points", "Lösung": "Solution",
    "Werkzeug": "Tool", "Ergebnis": "Result", "Übergabe": "Hand-over", "echtes Bild": "real image", "Auf dem Bild erkannt": "Recognised in the image", "Punkte": "Points",
    "Note laut Modell": "Grade according to model", " (erst ungültiges JSON)": " (invalid JSON first)", "Schlüssel": "Key", "Modell sagte": "Model said", "Note": "Grade",
    "keine – Treffer": "none – hit", " Note": " grade", "Die Modelle bekommen die Beschreibung als Text.": "The models get the description as text.", "Soll": "Expected", "Ist": "Actual",
    "Wertung": "Scoring", "Referenz": "Reference", "Senden": "Send", "Bewerten": "Grade", "Thinking": "Thinking", "Prompt": "Prompt", "Laden ins VRAM": "Loading into VRAM",
    // ---- data / import
    "Zurück zum vorigen Schritt": "Back to the previous step", "erst Datensatz laden": "load a dataset first", "Vorschau laden": "Load preview", "lädt Vorlagen …": "loading templates …",
    "Öffentliche Datensätze direkt laden – z. B. bekannte Benchmarks.": "Load public datasets directly – e.g. well-known benchmarks.", "Bekannte Benchmarks": "Well-known benchmarks",
    "Oder einen beliebigen Datensatz": "Or any dataset", "Suchen – z. B. trivia, quiz, math … oder Kaggle-Link einfügen": "Search – e.g. trivia, quiz, math … or paste a Kaggle link",
    "Datensatz finden": "Find dataset", "Datei wählen": "Choose file", "Spalten prüfen": "Check columns",
    "Dieser Datensatz enthält keine Datei, die die App lesen kann (CSV, JSON, JSONL, Excel, SQLite).": "This dataset contains no file the app can read (CSV, JSON, JSONL, Excel, SQLite).",
    "der übliche Teil für Benchmarks": "the usual split for benchmarks", "kleinste lesbare Datei": "smallest readable file",
    "„train“ ist Trainingsmaterial und meist deutlich größer.": "“train” is training material and usually much larger.", "Empfohlen für Benchmarks": "Recommended for benchmarks",
    "geprüft, laden ohne Anmeldung": "checked, load without signing in", "suche auf Kaggle …": "searching Kaggle …", "sehr groß": "very large",
    "Öffentliche und eigene private Datensätze.": "Public and your own private datasets.", "Öffentliche Datensätze – ohne Anmeldung.": "Public datasets – without signing in.",
    "Tabelle aus dem Netz laden. Google Sheets: Freigabe „Jeder mit dem Link“ und den Link hier einfügen.": "Load a table from the web. Google Sheets: share with “Anyone with the link” and paste the link here.",
    "host.docker.internal oder Server": "host.docker.internal or server", "Verschlüsselt (SSL/TLS)": "Encrypted (SSL/TLS)", "frage die Datenbank ab …": "querying the database …",
    "Abfrage ausführen": "Run query", "Fragen mit Zahl als Antwort": "Questions with a number as answer", "Fragen mit Textantwort": "Questions with a text answer",
    "Bitte Frage und Soll-Antwort auswählen.": "Please choose question and expected answer.", "Bitte Frage und Soll-Antwort auswählen": "Please choose question and expected answer",
    "übernehme …": "applying …", "Spalten selbst zuordnen": "Map columns yourself", "Frage *": "Question *", "Soll-Antwort *": "Expected answer *", "Soll-Antwort": "Expected answer",
    "Antwortmöglichkeiten": "Answer options", "Thema": "Topic", "Fertig zum Übernehmen": "Ready to apply", "Spalten zuordnen": "Map columns", "Fragen im Test": "Questions in the test",
    "wird geprüft und hinzugefügt …": "being checked and added …", "Dateien hierher ziehen oder klicken": "Drag files here or click",
    "Fragen aus jedem Thema – oder Bewertungs-Datensätze (aufgaben.json + referenz.json)": "Questions on any topic – or grading datasets (aufgaben.json + referenz.json)",
    "Datensatz hinzufügen": "Add dataset", "Dateien": "Files", "Noch nicht hochgeladen": "Not uploaded yet",
    "Pro Fach braucht es beide Dateien. Sobald die fehlende da ist, wird automatisch hochgeladen.": "Each subject needs both files. As soon as the missing one is there, it is uploaded automatically.",
    "Fehlende Datei auswählen": "Choose missing file", "Jetzt Modelle vergleichen": "Compare models now", "Spalten anpassen": "Adjust columns", "Demo-Datensatz laden": "Load demo dataset",
    "Datensatz entfernen": "Remove dataset", "Demo-Datensatz entfernen (lässt sich jederzeit wieder laden)": "Remove demo dataset (can be loaded again any time)",
    "Demo-Datensatz entfernen": "Remove demo dataset", "Demo-Datensatz entfernen? Du kannst ihn unter „Datensatz hinzufügen“ jederzeit wieder laden.": "Remove the demo dataset? You can load it again any time under “Add dataset”.",
    "Fast fertig": "Almost done", "Links eine Datei hineinziehen oder aus Hugging Face, Kaggle, Link oder Datenbank laden – oder links den Demo-Datensatz laden.":
      "Drag a file in on the left or load from Hugging Face, Kaggle, a link or a database – or load the demo dataset on the left.",
    "Alle (gefilterten) auswählen": "Select all (filtered)", "Einträge auswählen, um sie zu löschen": "Select entries to delete them", "Mitgelieferte Daten – nur ansehen": "Bundled data – view only",
    "Soll-Antwort · ": "Expected answer · ", "Musterlösung und Raster": "Model solution and rubric", "Keine Treffer.": "No matches.", "Demo-Datensatz": "Demo dataset", "Demo": "Demo",
    "Link": "Link", "Datenbank": "Database", "Hugging Face": "Hugging Face", "Kaggle": "Kaggle", "Vorschau": "Preview", "Zeilen": "Rows", "Spalte": "Column", "Tabelle": "Table",
    "Suchen …": "Search …", "Auswahl löschen": "Delete selection", "Alle Themen": "All topics", "Schülerantwort": "Student answer", "Referenzbewertung": "Reference grading",
    "Bewertungsraster": "Grading rubric", "Abbildung": "Figure", "Antwortmöglichkeit": "Answer option", "Optionen": "Options", "ID": "ID", "Bild": "Image",
    // ---- setup
    "Ollama": "Ollama", "Verbindung": "Connection", "Hardware": "Hardware", "Test": "Test", "GPU-Test": "GPU test", "Prüfer": "Grader", "Kaggle ": "Kaggle ",
    "Zurücksetzen": "Reset", "Einrichtungsassistent neu starten": "Restart setup wizard", "prüfe die Verbindung zu Ollama …": "checking the connection to Ollama …",
    "Modellvergleich": "Modellvergleich",
    "Vergleiche lokale Sprachmodelle auf deinen eigenen Daten – Fragen aus jedem Thema oder Bewertungsaufgaben. Zum Ausprobieren sind Demo-Daten dabei.":
      "Compare local language models on your own data – questions on any topic or grading tasks. Demo data is included to try it out.",
    "Beliebig viele Modelle treten auf demselben Datensatz an. Die Rangliste zeigt, welches am häufigsten richtig liegt.": "Any number of models compete on the same dataset. The ranking shows which one is right most often.",
    "Frei mit den Modellen chatten oder eine Aufgabe aus dem Datensatz bewerten lassen – mehrere Modelle nebeneinander.": "Chat freely with the models or have a task from the dataset graded – several models side by side.",
    "Eigene Fragen als Datei (CSV, Excel, JSON …) oder direkt aus Hugging Face, Kaggle, einem Link oder einer Datenbank.": "Your own questions as a file (CSV, Excel, JSON …) or directly from Hugging Face, Kaggle, a link or a database.",
    "Die Einrichtung dauert 2–5 Minuten plus Download der Modelle. Alles lässt sich später über das Zahnrad oben rechts ändern.": "Setup takes 2–5 minutes plus downloading the models. Everything can be changed later via the gear at the top right.",
    "Los geht’s": "Let’s go", "Einrichtung starten": "Start setup", "Sprache": "Language",
    "Verbindung zu Ollama": "Connection to Ollama",
    "Ollama führt die Modelle aus – hier auf diesem Rechner oder auf einem GPU-Server im Netz. Ich suche an den üblichen Stellen.": "Ollama runs the models – here on this computer or on a GPU server in the network. I’ll look in the usual places.",
    "Suche Ollama an den üblichen Adressen …": "Looking for Ollama at the usual addresses …", "Gib die Ollama-Adresse des Servers ein.": "Enter the server’s Ollama address.",
    "teste Verbindung …": "testing connection …", "Ollama nicht erreichbar: ": "Ollama not reachable: ", "Auslastung nicht erreichbar (": "Load monitor not reachable (",
    "). Ollama funktioniert trotzdem, nur die Live-Kurve fehlt.": "). Ollama still works, only the live chart is missing.", "Ollama auf dem Server": "Ollama on the server",
    "Was muss auf dem Server laufen?": "What has to run on the server?", "Ollama muss im Netz lauschen: ": "Ollama must listen on the network: ",
    "Für die Auslastung (optional) die Datei ": "For the load monitor (optional) copy the file ", " aus diesem Projekt auf den Server kopieren und starten: ": " from this project to the server and start it: ",
    "Beide Ports nur in einem vertrauenswürdigen Netz freigeben, am besten über ein VPN.": "Only open both ports in a trusted network, ideally via a VPN.",
    "Optional – wenn die Modelle auf einem stärkeren Rechner laufen sollen": "Optional – if the models should run on a more powerful computer",
    "Welche Verbindung ist die richtige?": "Which connection is the right one?", "Ollama im Container": "Ollama in the container",
    " ist mitgeliefert und läuft sofort, ohne Grafikkarte aber nur auf der CPU (langsam). Mit NVIDIA-Karte schaltest du die GPU im Schritt „Test“ frei.":
      " is bundled and runs right away, but without a graphics card only on the CPU (slow). With an NVIDIA card you enable the GPU in the “Test” step.",
    "Ollama auf diesem Rechner": "Ollama on this computer",
    " ist die beste Wahl auf Mac (Apple-Chip), mit AMD-Karten oder wenn Ollama schon installiert ist: ": " is the best choice on a Mac (Apple chip), with AMD cards or if Ollama is already installed: ",
    " lohnt sich, wenn dein Rechner keine oder eine kleine Grafikkarte hat und im Netz ein stärkerer Rechner steht.": " is worth it if your computer has no or a small graphics card and there is a more powerful computer in the network.",
    "Ollama lokal": "Ollama locally", "suche Ollama …": "looking for Ollama …",
    "die eingebaute Grafik des Prozessors. Ollama nutzt sie meist nicht – die Modelle laufen dann auf dem Prozessor. Kleine Modelle (2–4 B) gehen trotzdem gut.":
      "the processor’s built-in graphics. Ollama usually doesn’t use it – the models then run on the processor. Small models (2–4 B) still work well.",
    "eine Grafik, die Ollama im Container nicht nutzt.": "a graphics chip that Ollama in the container doesn’t use.", "wartet – höchstens zwei Downloads gleichzeitig": "waiting – at most two downloads at a time",
    "Ollama für Windows herunterladen": "Download Ollama for Windows", "Ollama für Mac herunterladen": "Download Ollama for Mac",
    "Installer ausführen – Ollama startet danach von selbst (Symbol unten rechts in der Taskleiste).": "Run the installer – Ollama then starts by itself (icon at the bottom right of the taskbar).",
    "Ollama in den Programme-Ordner ziehen und einmal öffnen (Symbol oben in der Menüleiste).": "Drag Ollama into the Applications folder and open it once (icon in the menu bar).",
    "suche Ollama auf diesem Rechner …": "looking for Ollama on this computer …",
    "Das mitgelieferte Ollama im Container brauchst du jetzt nicht mehr. Optional abschalten: in der Datei ": "You no longer need the bundled Ollama in the container. Optionally turn it off: in the file ",
    " das # vor ": " the # before ", "Noch nicht erreichbar. Ist Ollama installiert und gestartet? ": "Not reachable yet. Is Ollama installed and running? ",
    "Unter Windows: Symbol unten rechts in der Taskleiste.": "On Windows: icon at the bottom right of the taskbar.", "Auf dem Mac: Symbol oben in der Menüleiste.": "On a Mac: icon in the menu bar.",
    "Unter Linux: läuft der Dienst und lauscht auf 0.0.0.0?": "On Linux: is the service running and listening on 0.0.0.0?", "Ollama auf diesem Rechner installieren": "Install Ollama on this computer",
    "Mit der App verbinden": "Connect to the app",
    "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Läuft es auf dem Prozessor, ist das normal: hier „keine – nur CPU“ lassen, die Vorschläge zeigen dann kleine Modelle (2–4 B).":
      "Then install models – the GPU test shows whether the graphics chip is used. If it runs on the processor, that’s normal: leave “none – CPU only” here, the suggestions then show small models (2–4 B).",
    "Danach Modelle installieren – der GPU-Test zeigt, ob die Grafik genutzt wird. Wenn nicht, hier „keine – nur CPU“ wählen.": "Then install models – the GPU test shows whether the graphics chip is used. If not, choose “none – CPU only” here.",
    "z. B. Laptop-GPU (nur für die Anzeige)": "e.g. laptop GPU (display only)", "Deine Hardware": "Your hardware",
    "Wie viel Grafikspeicher (VRAM) hat die Karte, auf der Ollama läuft? Danach richten sich die Modell-Vorschläge.": "How much graphics memory (VRAM) does the card running Ollama have? The model suggestions are based on it.",
    "Grafikkarte": "Graphics card", " – ist ausgewählt.": " – is selected.", " Stimmt das nicht, wähle unten.": " If that’s wrong, choose below.",
    "Im Container keine Grafikkarte sichtbar. Dein Browser läuft auf: ": "No graphics card visible in the container. Your browser runs on: ",
    "Keine Grafikkarte gefunden. Mit Apple-Chip oder einer anderen Karte: wähle den Speicher unten, sonst „keine – nur CPU“.": "No graphics card found. With an Apple chip or another card: choose the memory below, otherwise “none – CPU only”.",
    "Das ist eine NVIDIA-Karte – die kann Ollama im Container nutzen: im Schritt „GPU-Test“ (bzw. Zahnrad → GPU-Test) den GPU-Modus einschalten.":
      "That is an NVIDIA card – Ollama in the container can use it: turn on GPU mode in the “GPU test” step (or gear → GPU test).",
    "Außerdem erkannt: ": "Also detected: ", "oder mehr": "or more", "keine – nur CPU": "none – CPU only", "Wo finde ich das selbst?": "Where do I find this myself?",
    "Linux/Windows mit NVIDIA: ": "Linux/Windows with NVIDIA: ",
    " im Terminal, Spalte „Memory“. Windows: Task-Manager → Leistung → GPU → „Dedizierter GPU-Speicher“. Mac mit Apple-Chip: etwa zwei Drittel des Arbeitsspeichers.":
      " in the terminal, column “Memory”. Windows: Task Manager → Performance → GPU → “Dedicated GPU memory”. Mac with Apple chip: about two thirds of the RAM.",
    "Installiere die Modelle, die du vergleichen willst – oder überspringe den Schritt und mach das später.": "Install the models you want to compare – or skip this step and do it later.",
    "Ollama ist nicht verbunden. Gehe zurück zu Schritt 2 oder überspringe diesen Schritt.": "Ollama is not connected. Go back to step 2 or skip this step.",
    "Ohne Modelle weiter": "Continue without models", "ohne Grafikkarte": "without a GPU", "läuft auch ohne Grafikkarte": "also runs without a graphics card", "ohne Grafikkarte langsam": "slow without a graphics card",
    "Vorschläge von Hugging Face": "Suggestions from Hugging Face", "lade Vorschläge …": "loading suggestions …", "Keine Vorschläge, die auf deine Karte passen.": "No suggestions that fit your card.",
    "Die Basismodelle des Benchmarks": "The benchmark’s base models", "Hugging Face durchsuchen, z. B. llama, mistral, phi …": "Search Hugging Face, e.g. llama, mistral, phi …",
    "Keine passenden Modelle gefunden": "No matching models found",
    "Test: läuft es auf der Grafikkarte?": "Test: does it run on the graphics card?",
    "Ich lade das kleinste installierte Modell und frage Ollama, wie viel davon im Grafikspeicher liegt.": "I load the smallest installed model and ask Ollama how much of it is in graphics memory.",
    "Für den Test brauchst du zuerst ein installiertes Modell.": "You need an installed model for the test first.", "Ollama ist noch nicht verbunden.": "Ollama is not connected yet.",
    "Test wiederholen": "Repeat test", "Test starten": "Start test", "Ollama läuft außerhalb dieses Containers": "Ollama runs outside this container",
    "Prüfe auf dem Rechner mit Ollama, ob die Grafikkarte erkannt wird (": "On the computer running Ollama, check whether the graphics card is detected (",
    " zeigt „GPU“ oder „CPU“). Bei NVIDIA hilft meist ein aktueller Treiber.": " shows “GPU” or “CPU”). With NVIDIA an up-to-date driver usually helps.",
    "Schneller mit Grafikkarte": "Faster with a graphics card", "Mac (Apple-Chip) oder AMD-Karte: Ollama direkt installieren (": "Mac (Apple chip) or AMD card: install Ollama directly (",
    "1. Einmalig das NVIDIA Container Toolkit installieren und bei Docker anmelden (Terminal):": "1. Install the NVIDIA Container Toolkit once and register it with Docker (terminal):",
    "2. Im Projektordner die GPU in der Datei ": "2. In the project folder, enable the GPU in the file ", " einschalten und neu starten:": " and restart:",
    " im Editor öffnen und das ": " in an editor and delete the ", " löschen. Danach hier „Test wiederholen“.": ". Then click “Repeat test” here.",
    "Prüfer (optional)": "Grader (optional)",
    "Ein starkes Cloud-Modell beurteilt als Gutachter, wie gut die lokalen Modelle bewertet haben. Jede OpenAI-kompatible API funktioniert. Ohne Schlüssel bleiben die gespeicherten Prüfer-Ergebnisse sichtbar.":
      "A strong cloud model acts as a reviewer and judges how well the local models graded. Any OpenAI-compatible API works. Without a key, stored grader results remain visible.",
    "gespeichert – leer lassen, um ihn zu behalten (gilt nur für diese Adresse)": "saved – leave empty to keep it (only valid for this address)",
    "Der Schlüssel kommt aus der Umgebung (PRUEFER_API_KEY in .env).": "The key comes from the environment (PRUEFER_API_KEY in .env).", "API-Schlüssel": "API key",
    "Der Schlüssel bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben. Er gilt nur für diese Adresse – wechselst du sie, gib ihn neu ein. Für jede Prüfung gehen Aufgabe, Musterlösung und Antworten an diesen Anbieter (keine echten personenbezogenen Daten verwenden) und kosten dort meist Bruchteile eines Cents.":
      "The key stays on your computer and is never sent back to the browser. It only applies to this address – if you change it, enter it again. For every check, task, model solution and answers go to this provider (don’t use real personal data) and usually cost fractions of a cent there.",
    "Speichern & testen": "Save & test", "Schlüssel löschen": "Delete key", "Adresse": "Address", "Modell beim Anbieter": "Model at the provider",
    "Alles zurücksetzen": "Reset everything", "Setzt die App auf den Zustand nach der Installation zurück. Danach startet der Einrichtungsassistent von vorn.": "Resets the app to the state after installation. The setup wizard then starts from the beginning.",
    "Wird gelöscht": "Will be deleted", "Bleibt erhalten": "Is kept", "alle Einstellungen (Verbindung, Hardware, Sicherheit, Werkzeuge)": "all settings (connection, hardware, security, tools)",
    "gespeicherte Schlüssel (Prüfer, Kaggle)": "saved keys (grader, Kaggle)", "alle eigenen Datensätze": "all your own datasets", "alle Ergebnisse und Läufe": "all results and runs",
    "die in Ollama installierten Modelle": "the models installed in Ollama", "der mitgelieferte Demo-Datensatz": "the bundled demo dataset", "setze zurück …": "resetting …",
    "Endgültig zurücksetzen": "Reset permanently", "Sicher? Das lässt sich nicht rückgängig machen.": "Sure? This cannot be undone.", "Zur Bestätigung ": "To confirm, ",
    "Alles zurücksetzen …": "Reset everything …",
    "Öffentliche Kaggle-Datensätze lädst du im Daten-Tab ohne Zugang. Nur für private Datensätze trägst du hier deinen API-Token ein.": "You load public Kaggle datasets in the Data tab without an account. Only for private datasets do you enter your API token here.",
    "Das ist keine gültige kaggle.json.": "That is not a valid kaggle.json.",
    "Token erzeugen: kaggle.com → Settings → API → „Create New Token“. Die geladene kaggle.json kannst du direkt hier einlesen.": "Create a token: kaggle.com → Settings → API → “Create New Token”. You can read the downloaded kaggle.json directly here.",
    "Der Key bleibt auf deinem Rechner und wird nie an den Browser zurückgegeben.": "The key stays on your computer and is never sent back to the browser.", "Zugang löschen": "Delete access",
    "Benutzername": "Username", "kaggle.json einlesen": "Read kaggle.json",
    "Die Oberfläche hat kein Login und ist nur auf diesem Rechner erreichbar. Mit diesen Schaltern legst du fest, was sie darf.": "The interface has no login and is only reachable on this computer. These switches decide what it may do.",
    "Modelle über die Oberfläche verwalten": "Manage models via the interface", "Hier im Assistenten (Schritt Modelle) kannst du Modelle von Hugging Face suchen und installieren.": "Here in the wizard (Models step) you can search and install models from Hugging Face.",
    "Modelle installierst du nur noch hier im Assistenten (Basismodelle) oder im Terminal mit „ollama pull“.": "You then only install models here in the wizard (base models) or in the terminal with “ollama pull”.",
    "Code in Antworten ausführen": "Run code in answers",
    "Code in Antworten wird im Modus „Mit Werkzeugen“ gestartet und getestet (höchstens 3 Sekunden, 512 MB, keine weiteren Prozesse). Nur mit Datensätzen aus vertrauenswürdiger Quelle einschalten.":
      "Code in answers is started and tested in “With tools” mode (at most 3 seconds, 512 MB, no further processes). Only enable it for datasets from a trusted source.",
    "Code wird nie gestartet – das Modell bewertet ihn nur. Empfohlen, vor allem bei Datensätzen aus fremder Quelle.": "Code is never started – the model only grades it. Recommended, especially for datasets from third-party sources.",
    "Von anderen Geräten im Netz zugreifen?": "Access from other devices in the network?", "Nur hinter einem Zugang mit Login (Reverse-Proxy oder VPN). Dann in ": "Only behind access with a login (reverse proxy or VPN). Then set the lines ",
    " die Zeilen ": " ", " und ": " and ", " (mit dem Host-Namen) setzen und neu starten.": " (with the host name) in it and restart.", "an": "on", "aus": "off",
    "Modelle laufen auf der Grafikkarte": "Models run on the graphics card", "Modelle laufen teilweise auf der CPU": "Models run partly on the CPU", "Modelle laufen auf der CPU (langsam)": "Models run on the CPU (slow)",
    "noch nicht getestet": "not tested yet", "Bereit – ohne Live-Funktionen": "Ready – without live features", "So ist dein Modellvergleich eingerichtet:": "This is how your Modellvergleich is set up:",
    "nicht verbunden": "not connected", "Als Nächstes": "Next steps", "Daten wählen": "Choose data",
    "Demo-Daten nutzen oder eigene Fragen laden – als Datei oder aus Hugging Face, Kaggle, Link oder Datenbank.": "Use the demo data or load your own questions – as a file or from Hugging Face, Kaggle, a link or a database.",
    "Daten öffnen": "Open data", "Modelle vergleichen": "Compare models", "Im Tab „Benchmark“ Modelle auswählen und starten – die Rangliste zeigt, welches am besten bewertet.": "Select models in the “Benchmark” tab and start – the ranking shows which one grades best.",
    "Benchmark öffnen": "Open benchmark", "Chatten und testen": "Chat and test", "Einzelne Aufgaben bewerten lassen oder frei chatten, mehrere Modelle nebeneinander.": "Have single tasks graded or chat freely, several models side by side.",
    "Chat öffnen": "Open chat", "Alle Einstellungen öffnest du jederzeit über das Zahnrad oben rechts.": "You can open all settings any time via the gear at the top right.",
    "lese die Einstellungen …": "reading the settings …", "Server nicht erreichbar: ": "Server not reachable: ", "Zur App ›": "To the app ›", "Fertig!": "Done!",
    "Einrichtung abschließen": "Finish setup", "Schritt": "Step", "von": "of",
    // ---- messages from the server (common)
    "Gerade läuft ein Benchmark – erst anhalten, dann zurücksetzen.": "A benchmark is running – stop it first, then reset.",
    "Während ein Benchmark läuft, wird nicht geprüft.": "No check while a benchmark is running.", "Nichts ausgewählt.": "Nothing selected.",
    "Kein API-Schlüssel für den Prüfer hinterlegt (Einrichtung → Prüfer)": "No API key stored for the grader (Setup → Grader)",
    "Nicht (mehr) in Ollama installiert – erneut herunterladen": "Not (or no longer) installed in Ollama – download again",
    "Kein Chat-Modell (z. B. Embedding-, Audio- oder Bildmodell)": "Not a chat model (e.g. embedding, audio or image model)",
    "Ollama kann das Modell nicht laden – vermutlich kein Sprachmodell (z. B. Musik- oder Bild-Generator)": "Ollama can’t load the model – probably not a language model (e.g. music or image generator)",
    "Ollama kann das Modell nicht laden – vermutlich kein Sprachmodell (z. B. Musik- oder Bild-Generator) oder eine zu neue Architektur": "Ollama can’t load the model – probably not a language model (e.g. music or image generator) or a too new architecture",
    "In diesem Datensatz schon gerechnet – wird übersprungen": "Already run on this dataset – will be skipped", "✓ fertig": "✓ done",
    "Modell hinzufügen": "Add model", "Rechner": "Calculator", "Sonst geht es bei schon gerechneten Modellen dort weiter, wo sie aufgehört haben": "Otherwise models that already ran continue where they left off",
    "System-Prompt (leer = ohne)": "System prompt (empty = none)", "Aufgaben durchsuchen …": "Search tasks …", "Fragen durchsuchen …": "Search questions …",
    "kann denken (Reasoning)": "can think (reasoning)", "Quantisierung: wie stark die Gewichte komprimiert sind – weniger Bit = kleiner und schneller, aber ungenauer": "Quantisation: how strongly the weights are compressed – fewer bits = smaller and faster, but less accurate",
    "mitgeliefert, startet mit docker compose ·": "bundled, starts with docker compose ·", "nicht erreichbar": "not reachable", "außerhalb von Docker installiert ·": "installed outside Docker ·",
    "ohne Docker gestartet ·": "started without Docker ·", "Willkommen": "Welcome", "Einrichten": "Set up", "Erst mal nur umsehen": "Just look around first", "Falle": "trap",
    // suggestions (server)
    "Zwischengröße der Qwen-Reihe: Lohnt der Schritt von 2B auf 4B?": "Mid-size of the Qwen series: is the step from 2B to 4B worth it?",
    "Kleinste Gemma 4 – direkter Vergleich mit der E4B.": "Smallest Gemma 4 – direct comparison with the E4B.", "Neue Familie. Klein und auf logisches Denken getrimmt.": "New family. Small and tuned for logical reasoning.",
    "DeepSeeks Denk-Modell in klein – denkt vor jeder Antwort.": "DeepSeek’s reasoning model in small – thinks before every answer.", "Europäischer Hersteller, liest auch Bilder.": "European vendor, also reads images.",
    "Ältere Generation, aber größer: Was schlägt was?": "Older generation, but larger: which one wins?", "Der bekannte Klassiker als Vergleich.": "The well-known classic for comparison.",
    "Hybrid-Architektur, sparsam im Speicher.": "Hybrid architecture, light on memory.",
    "verbinde …": "connecting …", "Senden (Enter)": "Send (Enter)", "Stopp": "Stop", "System-Prompt": "System prompt", "Keine": "None", "Ablauf": "Flow", "Eingabe": "Input",
    "System-Prompt + Verlauf": "System prompt + history", "in den Speicher": "into memory", "Prompt lesen": "Read prompt", "Mehr anzeigen": "Show more",
    "Stattdessen als Nachricht in den Chat": "Send as a chat message instead", "Kontext": "Context", "Kann": "Can", "4 Bit": "4 bit", "Im Chat testen": "Test in chat",
    "Quellen": "Sources", "mitgeliefert": "bundled", "Raster": "Rubric", "Einrichtung · Modellvergleich": "Setup · Modellvergleich", "Einrichtung": "Setup",
    "GPU-Server im Netz verwenden": "Use a GPU server in the network", "aktiv": "active", "Auslastung (optional)": "Load monitor (optional)", "Verbinden & testen": "Connect & test",
    "(bei systemd:": "(with systemd:", ". Sie gibt nur Messwerte heraus.": ". It only reports measurements.", "im Netz ·": "in the network ·",
    "http://gpu-server:11435/gpu (optional)": "http://gpu-server:11435/gpu (optional)",
    "Einstellungen für diesen Lauf": "Settings for this run", "angepasst": "customised", "Token-Grenze Direkt": "Token limit direct",
    "pro Antwort ohne Reasoning – Modelle, die immer nachdenken, brauchen mehr": "per answer without reasoning – models that always think need more",
    "Token-Grenze Reasoning": "Token limit reasoning", "Gedanken + Antwort im Modus „Mit Reasoning“": "Thoughts + answer in “With reasoning” mode",
    "Höher: Modelle werden seltener mitten im Gedanken abgeschnitten, der Lauf dauert länger und braucht mehr Grafikspeicher. Die Grenze fängt auch Endlosschleifen ab. Wird sie erhöht, rechnet der nächste Lauf nur die Antworten neu, die an der alten Grenze abgeschnitten wurden.":
      "Higher: models are cut off mid-thought less often; the run takes longer and needs more graphics memory. The limit also catches endless loops. If you raise it, the next run only recomputes the answers that were cut off at the old limit.",
    "Auf Standard zurücksetzen": "Reset to default",
    "Das Modell denkt vermutlich vor jeder Antwort nach. Mit höherer Token-Grenze (Einstellungen für diesen Lauf) erneut starten – dann werden nur diese Antworten neu gerechnet.":
      "The model probably thinks before every answer. Start again with a higher token limit (settings for this run) – then only these answers are recomputed.",
    "Erzeugte Token pro Sekunde bei der letzten Antwort, daneben der Schnitt dieses Modells": "Tokens per second for the last answer, next to it this model’s average",
    "In diesem Lauf insgesamt erzeugte Token, daneben der Schnitt pro Antwort des aktuellen Modells": "Tokens generated in this run in total, next to it the current model’s average per answer",
    "Die letzten Antworten von links nach rechts: grün = richtig, rot = falsch": "The latest answers from left to right: green = correct, red = wrong",
    "Teilweise gerechnet – es geht dort weiter": "Partly run – continues from there", "veraltet": "outdated",
    "Modell-Monitor": "Model monitor", "wartet": "waiting", "liest den Prompt": "reading the prompt", "denkt": "thinking", "antwortet": "answering",
    "✓ richtig": "✓ correct", "✗ falsch": "✗ wrong", "Einbettung": "Embedding", "Ausgabe": "Output", "Feed-Forward": "Feed-forward",
    "volle Attention": "full attention", "Sliding-Window-Attention": "sliding-window attention", "lineare Attention (rekurrent)": "linear attention (recurrent)",
    "Mamba / Zustandsraum": "Mamba / state space", "lese den Aufbau des Modells …": "reading the model’s architecture …", "wartet auf die erste Antwort …": "waiting for the first answer …",
    "liest den Prompt – alle Schichten gleichzeitig": "reading the prompt – all layers at once",
    "Token dieser Antwort · Farbe = Wahrscheinlichkeit, mit der das Modell es gewählt hat": "Tokens of this answer · colour = probability with which the model chose it",
    "Sicherheit je Token (Linie) und Unsicherheit über die Top-8-Kandidaten (Fläche)": "Confidence per token (line) and uncertainty over the top-8 candidates (area)",
    "Echt: Aufbau aus der Modelldatei, jedes Token mit seiner Wahrscheinlichkeit und den Alternativen von Ollama, Impulse im echten Token-Takt (0,7 s verzögert). Nicht sichtbar, weil Ollama es nicht herausgibt: einzelne Neuronen, Attention-Gewichte, gewählte Experten.":
      "Real: architecture from the model file, every token with its probability and the alternatives from Ollama, pulses at the real token rate (0.7 s delayed). Not shown because Ollama doesn’t expose it: individual neurons, attention weights, chosen experts.",
    "Denk-Token · Kandidaten": "Thinking token · candidates", "Nächstes Token · Kandidaten": "Next token · candidates", " Ø Sicherheit": " Ø confidence",
    " knappe Entscheidungen (< 50 %)": " close calls (< 50 %)", " Denk-Token": " thinking tokens", " Antwort-Token": " answer tokens", "unsicherste Stelle ": "least certain ",
    "Echter Abstand der letzten Token": "Real spacing of the latest tokens", "Länge des Vektors, der von Schicht zu Schicht weitergereicht wird (embedding_length)": "Length of the vector passed from layer to layer (embedding_length)",
    "Mixture of Experts: je Token werden so viele Experten-Netze gerechnet. Welche, gibt Ollama nicht heraus.": "Mixture of experts: this many expert networks are computed per token. Ollama doesn’t say which.",
    "Neuronen im Feed-Forward-Teil jeder Schicht": "Neurons in the feed-forward part of each layer", "So viele Token kann das Modell an jeder Stelle wählen": "The model can choose from this many tokens at every position",
    "Schichten des Modells mit den Token, die gerade hindurchlaufen": "The model’s layers with the tokens currently passing through",
    "Anzeige während des Laufs": "Display during the run", "Live-Werte": "Live values", "Tempo, Trefferquote, Zeit und Token des aktuellen Modells": "Speed, accuracy, time and tokens of the current model",
    "Aufbau des Modells und jedes Token mit seiner Wahrscheinlichkeit": "The model’s architecture and every token with its probability",
    "Schichten des Modells mit den Token, die gerade hindurchlaufen – Pfeiltasten zeigen die Daten einer Schicht": "The model’s layers with the tokens currently passing through – arrow keys show a layer’s data",
    "Jedes Token schaut per Attention auf alle bisherigen Token im Kontext und holt sich von dort Informationen.": "Every token uses attention to look at all previous tokens in the context and pulls information from them.",
    "Attention nur über ein Fenster der letzten Token (Sliding Window) – spart Speicher, sieht dafür nicht den ganzen Kontext.": "Attention only over a window of the most recent tokens (sliding window) – saves memory, but doesn’t see the whole context.",
    "Statt jedes frühere Token einzeln anzuschauen, fasst die Schicht den bisherigen Text in einem festen Zustand zusammen und aktualisiert ihn mit jedem Token.": "Instead of looking at every earlier token individually, the layer condenses the text so far into a fixed state and updates it with every token.",
    "Zustandsraum-Schicht ohne Attention: trägt einen komprimierten Zustand des bisherigen Textes weiter und aktualisiert ihn mit jedem Token.": "State-space layer without attention: carries a compressed state of the text so far and updates it with every token.",
    "Danach verarbeitet ein Feed-Forward-Netz jedes Token einzeln.": "Then a feed-forward network processes every token on its own.",
    "Dazu rechnet immer ein geteilter Experte.": "A shared expert is always computed as well.", "Welche Experten gewählt werden, gibt Ollama nicht heraus.": "Ollama doesn’t reveal which experts are chosen.",
    "Jedes Token wird hier in einen Vektor übersetzt – eine Zeile dieser Matrix pro Token im Wortschatz.": "Every token is translated into a vector here – one row of this matrix per token in the vocabulary.",
    "Am Ende wird der Vektor mit dieser Matrix in einen Wert für jedes Token im Wortschatz umgerechnet – daraus entstehen die Wahrscheinlichkeiten der Kandidaten.": "At the end this matrix turns the vector into a score for every token in the vocabulary – the candidates’ probabilities come from these scores.",
    "Attention-Köpfe": "Attention heads", "Key/Value-Köpfe": "Key/value heads", "Kopfgröße": "Head size", "Experten": "Experts", "Zustand (SSM)": "State (SSM)", "Normierung": "Normalisation",
    "Sonstiges": "Other", "Parameter gesamt": "Parameters total", "Gewichte": "Weights", "Form": "Shape", "Typ": "Type", "Parameter": "Parameters", "Wortschatz": "Vocabulary",
    "Breite": "Width", "Eigene Matrix": "Own matrix", "nein – dieselbe wie die Einbettung (gebunden)": "no – the same as the embedding (tied)", "ja": "yes",
    "Keine Gewichte in der Modelldatei gefunden.": "No weights found in the model file.", "Attention": "Attention",
    "Query, Key und Value zusammen": "Query, key and value combined", "Query": "Query", "Key": "Key", "Value": "Value", "Attention-Ausgabe": "Attention output", "Attention-Gate": "Attention gate",
    "Router (wählt die Experten)": "Router (chooses the experts)", "geteilter Experte": "shared expert", "Feed-Forward hoch": "Feed-forward up", "Feed-Forward-Gate": "Feed-forward gate",
    "Feed-Forward runter": "Feed-forward down", "Zustand: Eingang": "State: input", "Zustand: Ausgang": "State: output", "Zustand: Faltung": "State: convolution", "Zustand: Gates": "State: gates",
    "Zustand": "State", "Einbettungs-Matrix": "Embedding matrix", "Ausgabe-Matrix": "Output matrix",
    "wird bewertet": "being graded", "Die Ansicht wurde mitten in dieser Antwort geöffnet – deren Anfang liegt nicht mehr im Puffer. Die Werte gelten ab dem Einstieg.":
      "The view was opened in the middle of this answer – its beginning is no longer in the buffer. The values apply from that point on.",
    "Ansicht": "View", "Schichten": "Layers", "Entscheidungen": "Decisions", "gewählt": "chosen", "liest den Prompt …": "reading the prompt …",
    "Der echte Aufbau des Modells – jedes Token läuft durch alle Schichten": "The model’s real architecture – every token passes through all layers",
    "Netz der echten Kandidaten: je Token die 8 Möglichkeiten, die das Modell erwogen hat, mit ihrer Wahrscheinlichkeit": "Network of the real candidates: for each token the 8 options the model considered, with their probability",
    "Spalte = ein Token · Knoten = Kandidaten mit echter Wahrscheinlichkeit · Linien: gewähltes Token → Kandidaten der nächsten Stelle": "Column = one token · nodes = candidates with their real probability · lines: chosen token → candidates at the next position",
    "denkt immer": "always thinks",
    "Ollama kann das bei diesem Modell nicht abschalten – im Vergleich mit Modellen, die sofort antworten, hat es also mehr Rechenzeit.": "Ollama can’t turn this off for this model – compared with models that answer right away it gets more compute.",
    "Prüfer nicht verfügbar – freie Antworten werden gerade nur geschätzt. ": "Grader unavailable – free answers are currently only estimated. ",
    "Schlüssel oder Limit beim Anbieter prüfen (Zahnrad → Prüfer); geschätzte Antworten sind in der Rangliste markiert.": "Check the key or the limit at the provider (gear → Grader); estimated answers are marked in the ranking.",
    "Freie Antworten bewerten": "Grading free answers", "Mit Prüfer-KI": "With AI grader", "Ohne Prüfer": "Without grader", "neu prüfen": "check again",
    "prüfe den Prüfer …": "checking the grader …", "Kein Schlüssel hinterlegt (Zahnrad → Prüfer).": "No key stored (gear → Grader).",
    "Ein Cloud-Modell vergleicht jede Antwort mit der Soll-Lösung – genau, kostet beim Anbieter.": "A cloud model compares every answer with the reference solution – accurate, costs money at the provider.",
    "Nur geschätzt über Wortüberlappung mit der Soll-Lösung – kostenlos, bei Rechenwegen ungenau.": "Only estimated via word overlap with the reference solution – free, inaccurate for worked solutions.",
    "Freie Antworten werden in diesem Lauf ohne Prüfer-KI nur geschätzt": "Free answers are only estimated without AI grader in this run",
    "braucht Prüfer": "needs grader", "Kein Prüfer-Schlüssel hinterlegt.": "No grader key stored.",
    "Ansicht der Ergebnisse": "Results view", "Gesamt": "Overall", "Läufe": "Runs", "Alle Ergebnisse je Modell und Datensatz zusammen": "All results per model and dataset combined",
    "Jeder Durchlauf für sich – mit seinen Einstellungen": "Every run on its own – with its settings", "jeder Durchlauf für sich – nur die Antworten, die in diesem Lauf entstanden sind": "every run on its own – only the answers produced in that run",
    "Noch keine Läufe": "No runs yet", "Ab jetzt wird jeder gestartete Benchmark hier mit seinen Einstellungen festgehalten.": "From now on every benchmark you start is recorded here with its settings.",
    "angehalten": "stopped", "Token-Grenze je Antwort: direkt / mit Reasoning": "Token limit per answer: direct / with reasoning", "ohne Prüfer": "without grader",
    "Freie Antworten ohne Prüfer-KI nur geschätzt": "Free answers only estimated without AI grader", "komplett neu": "recomputed", "Vorhandene Ergebnisse der gewählten Modelle wurden verworfen": "Existing results of the selected models were discarded",
    "Modus": "Mode", "In diesem Lauf wurden keine neuen Antworten gespeichert (alles war schon gerechnet oder er wurde sofort angehalten).": "No new answers were stored in this run (everything was computed already or it was stopped right away).",
    "Läuft gerade in diesem Benchmark – erst anhalten": "Running in this benchmark – stop it first",
    "vorne": "top", "Bestes Modell dieses Laufs (Ø über die Datensätze)": "Best model of this run (Ø over the datasets)", " Modell": " model", " Modelle": " models", " Antworten": " answers",
    "jeder Durchlauf für sich – nur seine eigenen Antworten": "every run on its own – only its own answers", "Ø": "Ø",
    "rekonstruiert": "reconstructed", "Während ein Benchmark läuft, werden keine Läufe gelöscht": "Runs can’t be deleted while a benchmark is running",
    "Lauf löschen – seine Antworten verschwinden auch aus der Gesamt-Rangliste": "Delete run – its answers also disappear from the overall ranking",
    "Während ein Benchmark läuft, werden keine Läufe gelöscht – erst anhalten.": "Runs can’t be deleted while a benchmark is running – stop it first.",
    "Aus der Zeit vor der Lauf-Historie: alle älteren Antworten, deren Ergebnisdatei an diesem Tag begonnen wurde. Hat ein Modell später in derselben Datei weitergerechnet, steht das ebenfalls hier.":
      "From before the run history: all older answers whose result file was started on this day. If a model continued in the same file later, that is included here too.",
    "In diesem Lauf erzeugte Token": "Tokens generated in this run", "Von allen Läufen zusammen erzeugte Token": "Tokens generated by all runs together",
    "Antworten dieses Modells aus diesem Lauf löschen": "Delete this model’s answers from this run",
    "Keine Antwort (leer)": "No answer (empty)",
    " – älteres Modell, neuere sind meist besser": " – older model, newer ones are usually better", "Modell hat keinen Reasoning-Modus": "Model has no reasoning mode", "Modell kann keine Bilder lesen": "Model can’t read images",
    // ---- net view ("Blick ins Netz", net_view.js)
    "Blick ins Netz": "Look into the net", "· jede Zahl, die das Modell berechnet – echt, nichts simuliert": "· every number the model computes – real, nothing simulated",
    "Zeigt jede Zahl, die das Modell beim Antworten berechnet (Blick-Engine). Aus: nichts wird übertragen oder gerechnet.": "Shows every number the model computes while answering (Blick engine). Off: nothing is transferred or computed.",
    "Wie lese ich das? – mit den echten Zahlen erklärt": "How do I read this? – explained with the real numbers", "Ein Token zurück (←)": "One token back (←)",
    "Abspielen / Pause (Leertaste)": "Play / pause (space)", "Ein Token weiter (→)": "One token forward (→)", "Geschwindigkeit": "Speed",
    "Zeitleiste – klicken oder ziehen zum Spulen": "Timeline – click or drag to seek", "Zum neuesten Token springen": "Jump to the newest token",
    "Alle Zahlen, die das Modell für das gewählte Token berechnet – klicken für die exakten Werte": "All numbers the model computes for the chosen token – click for the exact values",
    "Frage (als Token)": "Question (as tokens)", "Teil der Frage – klicken: Netz an dieser Stelle zeigen": "Part of the question – click: show the net at this position",
    "Antwort – jedes Token ist ein Rechenschritt": "Answer – every token is one computation step", "Die besten Kandidaten (echte Wahrscheinlichkeit)": "The best candidates (real probability)",
    "negativ": "negative", "positiv": "positive", " · Farbe je Block bis zum 99-%-Betrag, darüber volle Farbe": " · colour per block up to the 99 % magnitude, full colour above",
    "lineare Attention (Zustand)": "linear attention (state)", "Mamba (Zustand)": "Mamba (state)", "lädt das Modell …": "loading the model …",
    "rechnet und schreibt mit …": "computing and recording …", "bereit": "ready", "schreibt …": "writing …", "jede Zahl aufgezeichnet": "every number recorded",
    "holt alle Werte exakt …": "fetching all values exactly …", "✓ aus der Aufnahme (volle Genauigkeit)": "✓ from the recording (full precision)",
    "✓ exakt nachgerechnet – Prüfsumme bitgleich mit der Aufnahme": "✓ recomputed exactly – checksum bit-identical with the recording", "✗ Nachrechnung weicht ab": "✗ recomputation differs",
    "Prüfsumme": "checksum", "Zahlen": "numbers", "kleinste": "smallest", "größte": "largest", "Mittel": "mean", "nicht endlich": "not finite",
    "Maus über die Werte: exakte Zahl": "Hover over the values: exact number", "Die Aufnahme läuft noch – ältere Schritte werden danach exakt nachgerechnet.": "Still recording – older steps are recomputed exactly afterwards.",
    "1 Kästchen = 1 Zahl": "1 square = 1 number", " · größter Betrag ": " · largest magnitude ", "klicken: alle Werte exakt": "click: all values exactly",
    "liest": "reads", "→ wählt": "→ picks", "Eingang": "Input", "Ausgang": "Output", "Rechenzeit (mit Mitschreiben)": "compute time (with recording)",
    "Modell wird geladen …": "Loading the model …", "Stelle unten eine Frage – dann erscheint hier jede Zahl, die das Modell berechnet.": "Ask a question below – then every number the model computes appears here.",
    "lädt die Zahlen dieses Schritts …": "loading the numbers of this step …",
    "Dieser Schritt ist nicht mehr im Speicher – er wird exakt nachgerechnet, sobald die Aufnahme fertig ist.": "This step is no longer in memory – it is recomputed exactly once the recording is finished.",
    "Blick-Engine nicht erreichbar – siehe engine/README.md": "Blick engine not reachable – see engine/README.md",
    "rechnet auf dem Prozessor (Grafikspeicher belegt)": "computing on the CPU (graphics memory in use)", "lädt die Attention-Gewichte …": "loading the attention weights …",
    "Was du siehst": "What you see", "Für das Token": "For the token", "hat das Modell": "the model computed", "in": "in",
    "berechnet. Jeder Block ist ein Rechenschritt, jedes Kästchen eine dieser Zahlen: orange = positiv, blau = negativ, dunkel = nahe 0. Hier vergrößert:": ". Every block is one computation step, every square one of these numbers: orange = positive, blue = negative, dark = near 0. Magnified here:",
    "Der Weg eines Tokens": "The path of a token", "Ein Token wird zuerst zu einem Vektor aus Zahlen (Eingang).": "A token first becomes a vector of numbers (input).",
    "Unten der echte Hauptstrom am Ende jeder Schicht – Zeile für Zeile siehst du, wie er sich verändert:": "Below, the real main stream at the end of every layer – row by row you see how it changes:",
    "Wohin das Token schaut (Attention)": "Where the token looks (attention)", "Die Entscheidung": "The decision",
    "Am Ende steht für jedes der möglichen Token eine Zahl (Logit). Daraus werden Wahrscheinlichkeiten; gewählt wird hier immer das wahrscheinlichste – darum ist jeder Lauf wiederholbar.": "At the end there is one number (logit) for every possible token. They become probabilities; here the most likely one is always chosen – that is why every run can be repeated.",
    "Gewählt:": "Chosen:", "Zeitleiste": "Timeline",
    "Wie ein Video: ▶/❚❚ pausiert, ◀ ▶ gehen ein Token weiter, die Geschwindigkeit geht bis 1/500 – dann siehst du, wie sich die Rechnung Block für Block durch die Schichten bewegt (weißer Rahmen = wird gerade gerechnet; die Zeitpunkte sind gemessen). LIVE springt zum neuesten Token. Grün auf der Leiste = schon im Browser, blau = in der Engine, grau = wird bei Bedarf exakt nachgerechnet.": "Like a video: ▶/❚❚ pauses, ◀ ▶ move one token, the speed goes down to 1/500 – then you see the computation move block by block through the layers (white frame = being computed right now; the times are measured). LIVE jumps to the newest token. Green on the bar = already in the browser, blue = in the engine, grey = recomputed exactly when needed.",
    "Warum das echt und vollständig ist": "Why this is real and complete",
    "Die Engine rechnet mit derselben Modelldatei wie Ollama und hängt sich an jeden Knoten des Rechengraphen. Werte, die nicht mehr im Speicher sind, rechnet sie aus den gleichen Token neu – und vergleicht eine Prüfsumme über jedes Bit mit der Aufnahme.": "The engine uses the same model file as Ollama and hooks into every node of the compute graph. Values no longer in memory are recomputed from the same tokens – and a checksum over every bit is compared with the recording.",
    "Große Blöcke zeigen in der Übersicht den größten Betrag einer Gruppe; ein Klick zeigt jede einzelne Zahl exakt.": "In the overview, large blocks show the largest magnitude of a group; a click shows every single number exactly.",
    "Bausteine dieses Modells": "Building blocks of this model", "Echte Gewichte aus": "Real weights from",
    "jede Zeile ist ein Kopf, jede Spalte ein früheres Token. Je heller, desto stärker fließt dessen Information in dieses Token ein. Jede Zeile ergibt zusammen genau 100 %.": "every row is a head, every column an earlier token. The brighter, the more of its information flows into this token. Every row adds up to exactly 100 %.",
    "Dieses Modell hat in diesem Schritt keine Softmax-Attention (z. B. nur Zustands-Schichten).": "This model has no softmax attention in this step (e.g. only state layers).",
    "Sobald die Aufnahme fertig ist, erscheinen hier die echten Attention-Gewichte.": "The real attention weights appear here once the recording is finished.",
    "Stell zuerst eine Frage. Alle Erklärungen hier zeigen dann die echten Zahlen des gerade gewählten Tokens.": "Ask a question first. All explanations here then show the real numbers of the chosen token.",
    "Ein Benchmark läuft und braucht die Grafikkarte – Blick ins Netz geht, sobald er fertig oder angehalten ist.": "A benchmark is running and needs the graphics card – Look into the net works once it is finished or stopped.",
    "Bitte eine Frage eingeben": "Please enter a question",
    // operations (ggml) and node names (llama.cpp)
    "Nachschlagen": "Look-up", "liest Zeilen aus einer Tabelle: beim Eingang den gelernten Vektor jedes Tokens, sonst gespeicherte Zustände": "reads rows from a table: at the input the learned vector of every token, otherwise stored states",
    "Matrix × Vektor": "Matrix × vector", "multipliziert mit gelernten Gewichten – hier entstehen neue Merkmale; jede Zahl ist eine gewichtete Summe aus Tausenden Eingängen": "multiplies with learned weights – new features arise here; every number is a weighted sum of thousands of inputs",
    "Mal (elementweise)": "Times (element-wise)", "multipliziert Zahl für Zahl, z. B. mit gelernten Skalen nach dem Normieren oder mit einem Tor (Gate)": "multiplies number by number, e.g. with learned scales after normalising or with a gate",
    "Plus": "Plus", "addiert zwei Vektoren – meist das Ergebnis einer Schicht auf den Hauptstrom (Residual)": "adds two vectors – mostly the result of a layer onto the main stream (residual)",
    "Normieren": "Normalise", "bringt den Vektor auf eine feste Größe, damit die Zahlen von Schicht zu Schicht nicht explodieren": "scales the vector to a fixed size so the numbers do not explode from layer to layer",
    "zieht den Mittelwert ab und teilt durch die Streuung": "subtracts the mean and divides by the spread", "Normieren (L2)": "Normalise (L2)", "teilt durch die Länge des Vektors": "divides by the length of the vector",
    "Softmax": "Softmax", "wandelt Werte in Anteile um, die zusammen 1 ergeben – bei Attention: wie stark jedes frühere Token beachtet wird": "turns values into shares that add up to 1 – in attention: how much attention each earlier token gets",
    "Position eindrehen": "Rotate in the position", "dreht Paare von Zahlen um einen Winkel, der von der Position des Tokens abhängt – so weiß das Modell, wo es steht": "rotates pairs of numbers by an angle that depends on the token's position – this is how the model knows where it is",
    "Skalieren": "Scale", "multipliziert mit einer festen Zahl": "multiplies by a fixed number",
    "Aktivierung (SiLU)": "Activation (SiLU)", "lässt positive Werte durch und dämpft negative – das macht das Netz nichtlinear": "lets positive values through and damps negative ones – this makes the net non-linear",
    "Aktivierung (GELU)": "Activation (GELU)", "lässt positive Werte durch und dämpft negative": "lets positive values through and damps negative ones",
    "Sigmoid": "Sigmoid", "drückt Werte zwischen 0 und 1 – ein Tor, das bestimmt, wie viel durchgelassen wird": "squeezes values between 0 and 1 – a gate that decides how much gets through",
    "Softplus": "Softplus", "macht Werte positiv (glatte Version von max(0, x))": "makes values positive (smooth version of max(0, x))",
    "SwiGLU": "SwiGLU", "die Neuronen des Feed-Forward-Teils: ein Zweig (Aktivierung) schaltet den anderen frei": "the neurons of the feed-forward part: one branch (activation) unlocks the other",
    "GeGLU": "GeGLU", "die Neuronen des Feed-Forward-Teils: ein Zweig schaltet den anderen frei": "the neurons of the feed-forward part: one branch unlocks the other", "GLU": "GLU", "ein Zweig schaltet den anderen frei": "one branch unlocks the other",
    "Aneinanderhängen": "Concatenate", "hängt zwei Blöcke von Zahlen aneinander": "joins two blocks of numbers",
    "Faltung": "Convolution", "mischt jedes Token mit den wenigen direkt davor (kurzes Gedächtnis)": "mixes every token with the few right before it (short memory)",
    "Zustand (Mamba)": "State (Mamba)", "aktualisiert den laufenden Gedächtnis-Zustand Token für Token": "updates the running memory state token by token",
    "Gedächtnis-Zustand": "Memory state", "lineare Attention: ein Zustand pro Kopf wird mit jedem Token korrigiert (Delta-Regel) und dann abgefragt – Ausgabe und neuer Zustand": "linear attention: one state per head is corrected with every token (delta rule) and then queried – output and new state",
    "Zustand (RWKV)": "State (RWKV)", "aktualisiert den laufenden Gedächtnis-Zustand": "updates the running memory state",
    "Füllen": "Fill", "setzt einen Speicherbereich auf einen festen Wert (z. B. leerer Zustand vor dem ersten Token)": "sets a memory area to a fixed value (e.g. empty state before the first token)",
    "Kopie": "Copy", "kopiert Werte": "copies values", "Exponential": "Exponential", "e hoch x": "e to the power of x", "Quadrat": "Square", "Wurzel": "Square root", "tanh": "tanh",
    "drückt Werte zwischen −1 und 1": "squeezes values between −1 and 1", "Sortieren": "Sort", "bei Mixture-of-Experts: welche Experten am besten passen": "in mixture of experts: which experts fit best",
    "Top-k": "Top-k", "wählt die besten Experten": "picks the best experts", "Experten-Matrix": "Expert matrix", "Mixture of Experts: nur die gewählten Experten rechnen": "mixture of experts: only the chosen experts compute",
    "Summe": "Sum", "addiert Zeilen": "adds rows", "Geteilt": "Divide", "teilt elementweise": "divides element-wise",
    "Auffüllen": "Pad", "hängt Nullen an, damit die Größe passt": "appends zeros so the size fits", "Begrenzen": "Clamp", "schneidet Werte an einer Unter- und Obergrenze ab": "cuts values off at a lower and upper bound",
    "Attention (verschmolzen)": "Attention (fused)", "Attention in einem Schritt – die Gewichte selbst wären unsichtbar, darum rechnet die Engine ohne": "attention in one step – the weights themselves would be invisible, so the engine computes without it",
    "Eingangs-Vektoren der Token": "input vectors of the tokens", "normierter Eingang der Attention": "normalised input of the attention", "Query: wonach dieses Token sucht": "query: what this token looks for",
    "Key: womit ein Token gefunden wird": "key: how a token is found", "Value: was ein Token weitergibt": "value: what a token passes on",
    "Ähnlichkeit Query·Key für jedes frühere Token (vor Softmax)": "similarity query·key for every earlier token (before softmax)",
    "Attention-Gewichte: wie stark jedes frühere Token beachtet wird (je Kopf)": "attention weights: how much each earlier token is attended to (per head)",
    "gewichtete Mischung der Values": "weighted mix of the values", "Ergebnis aller Köpfe": "result of all heads", "Ergebnis der Attention": "result of the attention",
    "Hauptstrom nach der Attention": "main stream after the attention", "normierter Eingang des Feed-Forward-Teils": "normalised input of the feed-forward part",
    "Tor-Zweig des Feed-Forward-Teils": "gate branch of the feed-forward part", "Wert-Zweig des Feed-Forward-Teils": "value branch of the feed-forward part",
    "die Neuronen des Feed-Forward-Teils": "the neurons of the feed-forward part", "Ergebnis des Feed-Forward-Teils": "result of the feed-forward part",
    "Hauptstrom am Ende der Schicht (Residual)": "main stream at the end of the layer (residual)", "normierter Endzustand": "normalised final state",
    "Logits: eine Zahl für jedes mögliche nächste Token": "logits: one number for every possible next token", "Ergebnis der linearen Attention": "result of the linear attention",
    "Faltung nach Aktivierung": "convolution after activation", "Lernrate der Delta-Regel je Kopf": "learning rate of the delta rule per head", "Vergessen-Tor je Kopf": "forget gate per head",
    "Tor-Zweig der Ausgabe": "gate branch of the output", "Tor der Attention-Ausgabe": "gate of the attention output", "Attention nach dem Tor": "attention after the gate",
    "Experten-Wahl: Punkte je Experte": "expert choice: score per expert", "Experten-Wahl: Wahrscheinlichkeiten": "expert choice: probabilities", "gewählte Experten": "chosen experts",
    "Rangfolge aller Experten für dieses Token (Nummern, bester zuerst)": "ranking of all experts for this token (numbers, best first)", "Gewicht jedes gewählten Experten": "weight of every chosen expert",
    "Ergebnis der gewählten Experten": "result of the chosen experts"
  };

  // patterns: texts with inserted values. Groups are translated too if they are dictionary entries themselves.
  const M = [
    [/^Schicht (\d+)$/, "Layer $1"], [/^Schritt (\d+): ([\d.,]+) %$/, "Step $1: $2 %"], [/^liest die Frage \((\d+) Token\)$/, "reads the question ($1 tokens)"],
    [/^Zahlen in (\d+) Rechenschritten für dieses Token$/, "numbers in $1 computation steps for this token"], [/^([\d.,]+) (Mio\.|Mrd\.|Tsd\.) Zahlen$/, "$1 $2 numbers"],
    [/^(\d+) Rechenschritten$/, "$1 computation steps"], [/^(\d+) von (\d+) nachgerechneten Schritten bitgleich$/, "$1 of $2 recomputed steps bit-identical"],
    [/^In dieser Sitzung: (\d+) von (\d+) nachgerechneten Schritten bitgleich\.$/, "In this session: $1 of $2 recomputed steps bit-identical."],
    [/^(\d+) Schichten auf der Grafikkarte, Rest Prozessor$/, "$1 layers on the graphics card, the rest on the CPU"],
    [/^1 Kästchen = größter Betrag aus ([\d.,]+)$/, "1 square = largest magnitude of $1"], [/^Je Zeile (\d+) aufeinanderfolgende Werte\.$/, "$1 consecutive values per row."],
    [/^Spalten = die (\d+) Token, die das Modell bisher kennt \(dahinter leere Plätze\), Zeilen = Köpfe\. Hell = stark beachtet\.$/, "Columns = the $1 tokens the model knows so far (empty slots after them), rows = heads. Bright = strongly attended."],
    [/^frühere Stelle (\d+)$/, "earlier position $1"], [/^ · Kopf (\d+)$/, " · head $1"],
    [/^Dann läuft dieser Hauptstrom durch (\d+) Schichten; jede rechnet etwas aus und addiert es dazu\.$/, "Then this main stream runs through $1 layers; each computes something and adds it."],
    [/^(\d+) abweichend!$/, "$1 differ!"],
    [/^(.+) – Verbindung zu Ollama und Grafikkarte$/, "$1 – connection to Ollama and graphics card"],
    [/^Ollama verbunden · (\d+) Modelle installiert$/, "Ollama connected · $1 models installed"],
    [/^([\d.,]+) Fragen$/, "$1 questions"], [/^([\d.,]+) Aufgaben$/, "$1 tasks"], [/^([\d.,]+) Antworten$/, "$1 answers"], [/^([\d.,]+) Modelle$/, "$1 models"],
    [/^([\d.,]+) Aufgaben und ([\d.,]+) Antworten$/, "$1 tasks and $2 answers"],
    [/^([\d.,]+) Aufgaben · ([\d.,]+) Antworten$/, "$1 tasks · $2 answers"],
    [/^([\d.,]+) Fragen · (.+)$/, "$1 questions · $2", true],
    [/^Gelöscht werden die (.+) sowie alle Ergebnisse der Modelle in diesem Datensatz\. Die Modelle selbst bleiben installiert\.$/, "This deletes the $1 and all model results in this dataset. The models themselves stay installed."],
    [/^In diesem Datensatz nicht im Modus „(.+)“ gerechnet$/, "Not run in “$1” mode in this dataset"],
    [/^Benchmark angehalten · ([\d.,]+) von ([\d.,]+) Antworten gespeichert\. Beim nächsten Start geht es dort weiter\.$/, "Benchmark stopped · $1 of $2 answers saved. The next start continues from there."],
    [/^([\d.,]+) von ([\d.,]+)$/, "$1 of $2"], [/^(\d+) von (\d+) Datensätzen$/, "$1 of $2 datasets"],
    [/^Veraltet – (.+) ist neuer$/, "Outdated – $1 is newer"], [/^veraltet · (.+) ist neuer$/, "outdated · $1 is newer"],
    [/^Doppelt – auch als (.+) installiert$/, "Duplicate – also installed as $1"], [/^doppelt · auch als (.+)$/, "duplicate · also as $1"],
    [/^([\d.,]+) Antworten · (\d+) Modelle? × (\d+) Datensätze$/, "$1 answers · $2 model(s) × $3 datasets"],
    [/^([\d.,]+) Antworten · (.+) Fragen$/, "$1 answers · $2 questions"],
    [/^(\d+) Modelle komplett neu rechnen$/, "Recompute $1 models completely"], [/^(\d+) Modelle antreten lassen$/, "Run $1 models"],
    [/^Die vorhandenen Ergebnisse von (\d+) Modell(?:en)? in (\d+) Datens(?:atz|ätzen) \(gewählte Modi\) werden gelöscht und komplett neu gerechnet\. Fortfahren\?$/, "The existing results of $1 model(s) in $2 dataset(s) (selected modes) will be deleted and recomputed completely. Continue?"],
    [/^noch ca\. (.+) (h|min|s)$/, "about $1 $2 left"],
    [/^(.+) wird gestoppt – die laufende Antwort wird abgebrochen und nicht gewertet, alles bisher Gerechnete bleibt gespeichert\.$/, "$1 is being stopped – the current answer is aborted and not scored; everything computed so far stays saved."],
    [/^(.+) rechnet noch die aktuelle Antwort fertig – danach ist Schluss, alles bisher Gerechnete bleibt gespeichert\.$/, "$1 is finishing the current answer – then it stops; everything computed so far stays saved."],
    [/^(.+) wird in den Grafikspeicher geladen – die erste Antwort dauert etwas länger …$/, "$1 is being loaded into graphics memory – the first answer takes a little longer …"],
    [/^Trefferquote von (.+) in diesem Lauf bisher$/, "Accuracy of $1 in this run so far"],
    [/^(\d+) Datensätze$/, "$1 datasets"],
    [/^Modus „(.+)“: je Datensatz die Trefferquote in diesem Modus, Token und Tempo ebenfalls nur aus diesem Modus\. Ø gesamt = Durchschnitt über die Datensätze, jeder zählt gleich\. Platz nur für Modelle, die alle gewählten Datensätze gerechnet haben\. \* = unvollständig\.$/,
      "Mode “$1”: per dataset the accuracy in this mode; tokens and speed also only from this mode. Ø overall = average over the datasets, each counts equally. Ranked only for models that ran all selected datasets. * = incomplete."],
    [/^(\d+) Antworten wurden am Token-Limit abgeschnitten und zählen als falsch\. (.*)$/, "$1 answers were cut off at the token limit and count as wrong. $2", true],
    [/^(\d+)× abgeschnitten$/, "$1× cut off"],
    [/^Ø (.+) Token pro Antwort$/, "Ø $1 tokens per answer"], [/^insgesamt (.+) Token erzeugt$/, "$1 tokens generated in total"],
    [/^(.+) Mio\.$/, "$1 M"],
    [/^Ergebnis von (.+) löschen\?$/, "Delete the result of $1?"],
    [/^Rangliste im Modus „(.+)“ \(Zeit, Token und Fallen ebenfalls nur aus diesem Modus\)\. (.*)$/, "Ranking in “$1” mode (time, tokens and traps also only from this mode). $2", true],
    [/^Rangliste im Modus „(.+)“ \(Zeit und Token ebenfalls nur aus diesem Modus\)\. (.*)$/, "Ranking in “$1” mode (time and tokens also only from this mode). $2", true],
    [/^(\d+) freie Antworten ohne Prüfer nur geschätzt$/, "$1 free answers only estimated without grader"],
    [/^(\d+) Antworten ohne Werkzeug \(Modell unterstützt keine Werkzeuge\)$/, "$1 answers without tool (model doesn’t support tools)"],
    [/^ · noch (.+)$/, " · $1 left"], [/^(\d+) % · (.+) von (.+) GB$/, "$1 % · $2 of $3 GB"], [/^(.+) % · (.+) von (.+) GB( · noch .+)?$/, "$1 % · $2 of $3 GB$4", true],
    [/^(.+) ist installiert$/, "$1 is installed"],
    [/^(\d+) Downloads? – (.+)$/, "$1 download(s) – $2", true], [/^(\d+) aktiv · laufen weiter, auch wenn du Fenster schließt$/, "$1 active · keep running even if you close windows"],
    [/^Kein Modell passt zu „(.+)“\.$/, "No model matches “$1”."],
    [/^(.+) löschen\? Die Modelldatei wird aus Ollama entfernt\.$/, "Delete $1? The model file will be removed from Ollama."],
    [/^(.+) braucht ein neueres Ollama\.$/, "$1 needs a newer Ollama."], [/^(\d+) Modelle brauchen ein neueres Ollama\.$/, "$1 models need a newer Ollama."],
    [/^Installiert ist Version (.+?)(?:, die neueste ist (.+?))?\. Die Architektur (.*) kennt diese Version noch nicht\. Nach dem Update prüft die App die Modelle selbst neu\.$/,
      "Installed is version $1, newest is $2. This version doesn’t know the architecture $3 yet. After the update the app re-checks the models itself."],
    [/^Braucht ein neueres Ollama – Version (.+) kennt die Architektur „(.+)“ noch nicht$/, "Needs a newer Ollama – version $1 doesn’t know the architecture “$2” yet"],
    [/^Suchergebnisse für „(.+)“$/, "Search results for “$1”"], [/^Ergebnisse für „(.+)“$/, "Results for “$1”"], [/^Treffer für „(.+)“$/, "Results for “$1”"],
    [/^Deine Karte: (.+) GB – empfohlen wird, was hineinpasst\.$/, "Your card: $1 GB – recommended is what fits."],
    [/^(.+) · (\d+) Punkte$/, "$1 · $2 points"], [/^Antwort (\d+)$/, "Answer $1"], [/^Bewerten mit (\d+) Modellen$/, "Grade with $1 models"],
    [/^Frage stellen an (\d+) Modelle$/, "Ask $1 models"], [/^Frage · (.+)$/, "Question · $1"],
    [/^(\d+) Wörter gedacht$/, "$1 words of thinking"], [/^ · (\d+) Token\/s$/, " · $1 tokens/s"], [/^([\d.,]+) Token$/, "$1 tokens"],
    [/^Gesamt (.+) s laut Ollama · (.+) s im Browser$/, "Total $1 s according to Ollama · $2 s in the browser"],
    [/^(.+) von (.+) P\.$/, "$1 of $2 pts."], [/^Referenz: Note (.+) · (.+) P\. – (.*)$/, "Reference: grade $1 · $2 pts. – $3"],
    [/^lade (.+) Zeilen von Hugging Face …$/, "loading $1 rows from Hugging Face …"], [/^lade (.+) und erkenne die Spalten …$/, "loading $1 and detecting the columns …"],
    [/^Andere Dateien \((\d+)\)$/, "Other files ($1)"], [/^(\d+) weitere Dateien? in einem nicht unterstützten Format ausgeblendet\.$/, "$1 more file(s) in an unsupported format hidden."],
    [/^(\d+) Arten · nur lesend, höchstens 5000 Zeilen\. Passwörter und Tokens werden nicht gespeichert\.$/, "$1 kinds · read-only, at most 5000 rows. Passwords and tokens are not stored."],
    [/^(\d+) Tabellen? gefunden\. Die Datei wird nur gelesen\.$/, "$1 table(s) found. The file is only read."], [/^alle (.+)$/, "all $1"],
    [/^Multiple-Choice-Fragen \((.+)\)$/, "Multiple-choice questions ($1)"],
    [/^Frage aus „(.+)“ · Antwort aus „(.+?)“(.*)$/, "Question from “$1” · answer from “$2”$3"],
    [/^„(.+)“: (\d+) Fragen \((.+)\)\.$/, "“$1”: $2 questions ($3).", true], [/^„(.+)“: (\d+) Fragen erkannt \((.+)\)\.$/, "“$1”: $2 questions detected ($3).", true],
    [/^„(.+)“ hinzugefügt: (\d+) Aufgaben, (\d+) Antworten\.$/, "“$1” added: $2 tasks, $3 answers."],
    [/^Antwortmöglichkeiten sonst aus den Spalten (.+)\.$/, "Otherwise answer options from the columns $1."],
    [/^ · erste (.+) von (.+) Zeilen$/, " · first $1 of $2 rows"], [/^(.+) ist kein gültiges JSON\.$/, "$1 is not valid JSON."],
    [/^Bewerten · (.+) · (\d+) Aufgaben · (\d+) Antworten$/, "Grading · $1 · $2 tasks · $3 answers"],
    [/^Für (.+) fehlt noch (.+)\. Leg sie links nach – dann wird automatisch hochgeladen\.$/, "$2 is still missing for $1. Add it on the left – it will then be uploaded automatically."],
    [/^(\d+) ausgewählt$/, "$1 selected"], [/^(\d+) von (\d+) (Fragen|Aufgaben|Antworten|Einträgen?)$/, "$1 of $2 $3", true], [/^(.+) auswählen$/, "Select $1"],
    [/^(.+) · Referenz: Note (.+) \((.+) P\.\)$/, "$1 · reference: grade $2 ($3 pts.)"], [/^Weitere anzeigen \((\d+) übrig\)$/, "Show more ($1 left)"],
    [/^(\d+) (Fragen|Aufgaben|Antworten|Einträge|Eintrag|Frage|Aufgabe|Antwort) gelöscht$/, "$1 $2 deleted", true],
    [/^Fehler (\d+)$/, "Error $1"], [/^Ollama (.+) erreichbar · (\d+) Modelle? installiert$/, "Ollama $1 reachable · $2 model(s) installed"],
    [/^Ollama (.+) · (\d+) Modelle?$/, "Ollama $1 · $2 model(s)"],
    [/^Verbunden mit Ollama (.+) auf diesem Rechner · (\d+) Modelle? installiert\.$/, "Connected to Ollama $1 on this computer · $2 model(s) installed."],
    [/^(\d+) Treffer ausgeblendet: zu groß für (.+) GB\.$/, "$1 results hidden: too large for $2 GB."],
    [/^Es erscheinen nur Modelle, die mit Kontext in (.+) GB passen \(4-Bit-Version\)\. Download einmalig, je Modell ca\. 2–10 GB – läuft im Hintergrund weiter, auch wenn du den Assistenten schließt\.$/,
      "Only models that fit into $1 GB including context are shown (4-bit version). One-time download, about 2–10 GB per model – continues in the background even if you close the wizard."],
    [/^Läuft komplett auf der Grafikkarte: (.+) GB im VRAM, geladen in (.+) s\.$/, "Runs entirely on the graphics card: $1 GB in VRAM, loaded in $2 s."],
    [/^Läuft nur teilweise auf der Grafikkarte \((\d+) %\)\. Das Modell ist zu groß für den VRAM, der Rest läuft langsam auf der CPU\.$/, "Runs only partly on the graphics card ($1 %). The model is too large for the VRAM, the rest runs slowly on the CPU."],
    [/^Läuft auf der CPU \((.+) GB im Arbeitsspeicher\)\. Das funktioniert, ist aber deutlich langsamer\.$/, "Runs on the CPU ($1 GB in RAM). That works, but is much slower."],
    [/^So nutzt Ollama deine (.+)$/, "How Ollama uses your $1"], [/^Verbunden \((.+) s\)\. Antwort: „(.*)“$/, "Connected ($1 s). Answer: “$2”"],
    [/^nur dieser Rechner · Modelle verwalten (an|aus) · Code ausführen (an|aus)$/, "this computer only · manage models $1 · run code $2", true],
    [/^ab (\d+) GB$/, "from $1 GB"], [/^(.+) Mrd\.$/, "$1 B"], [/^(Jan\.|Feb\.|März|Apr\.|Mai|Juni|Juli|Aug\.|Sep\.|Okt\.|Nov\.|Dez\.) (\d{4})$/, "$1 $2", true],
    [/^Note (.+)$/, "Grade $1"], [/^Schritt (\d+) von (\d+)$/, "Step $1 of $2"], [/^(\d+) Fehler-Einträge?$/, "$1 error entries"],
    [/^gewählt (.+), richtig (.+)$/, "chosen $1, correct $2"], [/^Prüfer nicht erreichbar \((.+)\), geschätzt: (.+)$/, "Grader not reachable ($1), estimated: $2"],
    [/^ohne Prüfer geschätzt \(Wortüberlappung\): (.+)$/, "estimated without grader (word overlap): $1"],
    [/^„(.+)“ in der Antwort\?$/, "“$1” in the answer?"], [/^(.+) vs\. (.+)$/, "$1 vs. $2"],
    [/^(.+) – ist ausgewählt\.$/, "$1 – is selected."],
    [/^· ([\d.,]+) Fragen$/, "· $1 questions"], [/^(.+) · (\d+) Punkte · Klasse (.+)$/, "$1 · $2 points · grade $3"], [/^Bewerten mit (.+)$/, "Grade with $1"],
    [/^Erschienen bzw\. auf Hugging Face seit (.+)$/, "Released or on Hugging Face since $1"], [/^nicht: (.+)$/, "no: $1", true],
    [/^Auf Hugging Face seit (.+?)( – älteres Modell, neuere sind meist besser)?$/, "On Hugging Face since $1$2", true],
    [/^(.+) · Referenz: Note (.+) \((.+) P\.\) · Falle$/, "$1 · reference: grade $2 ($3 pts.) · trap"], [/^(.+) · Fragen$/, "$1 · questions"],
    [/^Antworten · (.+) Fragen$/, "answers · $1 questions"], [/^Antworten · (\d+) Modelle? × (\d+) Datensätze$/, "answers · $1 model(s) × $2 datasets"],
    [/^(.+)\. Die Fehlversuche zählen nicht als Antworten\.$/, "$1. The failed attempts don’t count as answers.", true],
    [/^(\d+) Mrd\. \(aktiv (\d+)\)$/, "$1 B (active $2)"],
    [/^([\d.,]+) Token( \(Standard\))?$/, "$1 tokens$2", true], [/^ \(Standard\)$/, " (default)"], [/^\(Standard\)$/, "(default)"],
    [/^(.+) · (Direkt|Mit Reasoning|Mit Werkzeugen|Nur Aufgabe|Mit Bild|Mit Musterlösung)$/, "$1 · $2", true],
    [/^zuletzt (.+)$/, "latest $1"], [/^letzte (\d+)$/, "last $1"], [/^Ø (.+)\/Antw\.$/, "Ø $1/answer"],
    [/^(.+) s · ([\d.,]+) Token$/, "$1 s · $2 tokens"], [/^· Antwort: (.*)$/, "· Answer: $1"],
    [/^(.+) Parameter$/, "$1 parameters", true], [/^(.+) Tsd\.$/, "$1 K"], [/^(\d+) Schichten$/, "$1 layers"], [/^Breite (.+)$/, "width $1"], [/^(\d+) Köpfe$/, "$1 heads"],
    [/^(\d+) von (\d+) Experten$/, "$1 of $2 experts"], [/^Wortschatz (.+)$/, "vocabulary $1"], [/^FFN (.+)$/, "FFN $1"], [/^(.+) Token\/s$/, "$1 tokens/s"],
    [/^Experten \((\d+) von (\d+) je Token\)$/, "Experts ($1 of $2 per token)"], [/^aus (.+) möglichen Token$/, "out of $1 possible tokens"],
    [/^Prompt (.+) Token in (.+) s$/, "prompt $1 tokens in $2 s"], [/^(.+) Gewichte laut Modelldatei$/, "$1 weights according to the model file"],
    [/^Attention-Köpfe je Schicht, Kopfgröße (.+)$/, "Attention heads per layer, head size $1"], [/^Quantisierung: (.+)$/, "Quantisation: $1"],
    [/^(\d+) × (.+)$/, "$1 × $2", true],
    [/^Schicht (\d+) von (\d+)$/, "Layer $1 of $2"], [/^(\d+) von (\d+) je Token$/, "$1 of $2 per token"], [/^Fenster: (.+) Token\.$/, "Window: $1 tokens."],
    [/^Danach wählt ein Router je Token (\d+) von (\d+) Experten-Netzen\.$/, "Then a router picks $1 of $2 expert networks per token."],
    [/^Normierungs-Vektoren \((.+) Werte\) nicht einzeln aufgeführt\.$/, "Normalisation vectors ($1 values) not listed individually."],
    [/^(.+) · ([A-Z0-9_?]+)$/, "$1 · $2", true],
    [/^ab Token (.+) dieser Antwort$/, "from token $1 of this answer"],
    [/^In (\d+) % der (\d+) gezählten Antworten hat das Modell im Modus „Direkt“ erst nachgedacht \(Ø (.+) Denk-Token\)\. (.*)$/, "In $1 % of the $2 counted answers the model thought first in “Direct” mode (Ø $3 thinking tokens). $4", true],
    [/^(.+) (hat|haben) Fragen ohne feste Antwortform\.$/, "$1 contain(s) questions without a fixed answer format."],
    [/^noch \$(.+) von \$(.+)$/, "$$1 of $$2 left"], [/^bisher \$(.+) verbraucht$/, "$$1 used so far"],
    [/^Limit des Schlüssels aufgebraucht \((.+) von (.+) \$\)$/, "The key’s limit is used up ($1 of $2 $)"],
    [/^(?:(\d+) von (\d+) Fragen haben eine freie Antwort|Der Datensatz hat Fragen mit freier Antwort) – sicher bewerten kann sie nur die Prüfer-KI\. ?(Gerade nicht verfügbar, ohne Prüfer wird nur geschätzt\. )?(.*)$/,
      "$1/$2 questions have a free answer – only the AI grader can grade them reliably. $3$4", true],
    [/^Gerade nicht verfügbar, ohne Prüfer wird nur geschätzt\. $/, "Currently unavailable – without grader answers are only estimated. "],
    [/^Grenze (.+) \/ (.+)$/, "limit $1 / $2"], [/^(\d+) (Modell|Modelle) · (.+) neue Antworten · (.+)$/, "$1 model(s) · $3 new answers · $4"],
    [/^Ergebnisse löschen \((.+)\)$/, "Delete results ($1)"], [/^Ergebnisse von (.+) in (?:„(.+)“|(\d+) Datensätzen) löschen\? Das lässt sich nicht rückgängig machen\.$/, "Delete the results of $1 in $2$3? This cannot be undone."],
    [/^(.+) ist Teil des laufenden Benchmarks auf diesem Datensatz – erst anhalten, dann löschen\.$/, "$1 is part of the running benchmark on this dataset – stop it first, then delete."],
    [/^Lauf vom (.+) löschen\? Seine (.+) Antworten werden aus allen Ergebnissen entfernt – auch aus der Gesamt-Rangliste\. Das lässt sich nicht rückgängig machen\.$/, "Delete the run from $1? Its $2 answers will be removed from all results – including the overall ranking. This cannot be undone."],
    [/^(.+) Antworten gelöscht$/, "$1 answers deleted"],
    [/^Antworten von (.+) aus dem Lauf vom (.+) löschen\? Sie verschwinden auch aus der Gesamt-Rangliste\. Das lässt sich nicht rückgängig machen\.$/, "Delete the answers of $1 from the run of $2? They also disappear from the overall ranking. This cannot be undone."],
    [/^Bewertungen · (.+)$/, "gradings · $1"], [/^· ([\d.,]+) Antworten$/, "· $1 answers"], [/^(.+) Mrd\. Parameter$/, "$1 B parameters"],
    [/^(.+) · (\d+) P\. · (\d+) Antworten$/, "$1 · $2 pts. · $3 answers"], [/^Restzeit: (.+)$/, "Time left: $1"],
  ];

  const ORIGINALS = new WeakMap(), UNTRANSLATED = new Set();   // text node → German original text
  const ATTRIBUTES = ["title", "placeholder", "aria-label"];
  const core = (t) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); return [m[1], m[2], m[3]]; };
  function translate(t) {
    if (language === "de" || !t || !/[A-Za-zÄÖÜäöü]/.test(t)) return t;
    if (W[t] != null) return W[t];
    const [a, k, e] = core(t);
    if (W[k] != null) return a + W[k] + e;
    for (const [re, target, recursive] of M) {
      const m = re.exec(k);
      if (m) return a + target.replace(/\$(\d)/g, (_, i) => { const g = m[+i] ?? ""; return recursive || W[g.trim()] != null ? translate(g) : g; }) + e;
    }
    return t;
  }
  const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);
  const isExcluded = (n) => { for (let e = n.nodeType === 1 ? n : n.parentElement; e; e = e.parentElement) { if (SKIPPED_TAGS.has(e.tagName) || e.translate === false || e.isContentEditable) return true; } return false; };
  function text(n) {
    if (isExcluded(n)) return;
    const now = n.nodeValue, old = ORIGINALS.get(n);
    const de = old && (old.de === now || old.en === now) ? old.de : now;   // set anew by the app → new original
    const en = translate(de);
    ORIGINALS.set(n, { de, en });
    if (language === "en" && en === de && /[a-zäöüß]{3}/i.test(de)) UNTRANSLATED.add(de.trim());   // for the smoke test: what is not translated (yet)
    const expected = language === "en" ? en : de;
    if (expected !== now) n.nodeValue = expected;
  }
  function attr(el) {
    if (el.closest("[translate=no]")) return;
    for (const a of ATTRIBUTES) {
      if (!el.hasAttribute(a)) continue;
      const k = "data-de-" + a, now = el.getAttribute(a), old = el.getAttribute(k);
      const de = old != null && (old === now || translate(old) === now) ? old : now;
      if (old !== de) el.setAttribute(k, de);
      const expected = language === "en" ? translate(de) : de;
      if (language === "en" && expected === de && /[a-zäöüß]{3}/i.test(de)) UNTRANSLATED.add("@" + a + ": " + de);
      if (expected !== now) el.setAttribute(a, expected);
    }
  }
  function translateTree(root) {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) attr(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? text(n) : attr(n);
  }
  let observer = null;
  function start() {
    document.documentElement.lang = language;
    if (observer) return;
    observer = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") text(m.target);
        else if (m.type === "attributes") { if (!m.attributeName.startsWith("data-de-")) attr(m.target); }
        else m.addedNodes.forEach(translateTree);
      }
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
    if (document.body) translateTree(document.body);
    document.title = translate(document.title);
  }
  // translate browser dialogs too
  const c = window.confirm.bind(window), al = window.alert.bind(window);
  window.confirm = (t) => c(translate(String(t)));
  window.alert = (t) => al(translate(String(t)));

  window.I18N = {
    get code() { return language; },
    get locale() { return language === "en" ? "en-US" : "de-DE"; },
    t: translate,
    untranslated: () => [...UNTRANSLATED],
    set(updated) {
      if (updated !== "de" && updated !== "en") return;
      try { localStorage.setItem(STORAGE_KEY, updated); } catch {}
      if (updated === language) return;
      language = updated;
      document.documentElement.lang = language;
      if (document.body) translateTree(document.body);
      window.dispatchEvent(new CustomEvent("i18n:change", { detail: language }));
    },
  };
  // other windows of the same app (e.g. the settings iframe) switch along
  window.addEventListener("storage", (ev) => { if (ev.key === STORAGE_KEY && ev.newValue) window.I18N.set(ev.newValue); });
  start();   // already in <head>: everything the parser and later scripts insert is translated on insertion
  document.addEventListener("DOMContentLoaded", () => { if (document.body) translateTree(document.body); document.title = translate(document.title); });
  if (language === "en") document.documentElement.lang = "en";
})();
