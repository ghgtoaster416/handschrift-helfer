// Help: how it works, the iPad shortcut, backups.
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const url = location.origin + location.pathname;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Schließen">✕</button>
        <h2>So funktioniert’s</h2>
        <ol>
          <li><b>Einmalig:</b> Unter „Handschrift“ → „Einrichten“ jedes Zeichen bis zu 10-mal mit dem Apple Pencil schreiben.</li>
          <li>In Claude auf <b>Kopieren</b> tippen, hier einfügen.</li>
          <li><b>Generieren</b> → <b>In GoodNotes öffnen</b>. Die Schrift ist echte Tinte: radieren, Lasso, umfärben.</li>
        </ol>

        <h3>Noch schneller: iPad-Kurzbefehl</h3>
        <p>Damit reicht nach dem Kopieren ein Tipp auf den Kurzbefehl (oder „Hey Siri, In Handschrift“):</p>
        <ol>
          <li>App <b>Kurzbefehle</b> öffnen → <b>+</b> → Name: <i>In Handschrift</i>.</li>
          <li>Aktion <b>Zwischenablage abrufen</b> hinzufügen.</li>
          <li>Aktion <b>URL-Codierung</b> (Modus: Codieren) hinzufügen.</li>
          <li>Aktion <b>Text</b> hinzufügen mit: <code>{url}#text=</code> und direkt dahinter die Variable <i>URL-codierter Text</i>.</li>
          <li>Aktion <b>URLs öffnen</b> hinzufügen.</li>
        </ol>
        <p className="hint">Der Text steht nur hinter dem „#“ der Adresse – dieser Teil wird nie an einen Server geschickt.</p>

        <h3>Auf anderen Geräten / für Freunde</h3>
        <p>
          Deine Handschrift bleibt auf diesem Gerät. Über „Handschrift“ → „Sichern“ bekommst du eine Datei, die du auf dem
          anderen Gerät mit „Laden“ wieder einspielst. Freunde öffnen einfach die gleiche Adresse und richten ihre eigene Schrift ein.
        </p>
        <h3>Formeln, Tabellen, Mindmaps</h3>
        <p>
          Formeln aus Claude (<code>$…$</code>, <code>$$…$$</code>) werden wie von Hand gesetzt: Brüche übereinander mit dem Bruchstrich auf
          der Linie, Wurzeln, Hoch-/Tiefzahlen, Summen, Integrale, Gleichungssysteme mit Klammer, Matrizen. Tabellen aus Claude
          werden übernommen. Mit <b>▦ Als Tabelle</b> und <b>🧠 Als Mindmap</b> unter dem Textfeld wird aus dem Text (oder nur der
          Markierung) eine Tabelle oder Mindmap; <b>↶ Wie vorher</b> macht das rückgängig. Tabellen-Linien und die
          Buchstaben-Position (mittig zwischen den Linien oder auf der Linie) stellst du unten bei „Mehr“ und „Schrift“ ein.
        </p>

        <h3>Zugang</h3>
        <p>
          Die App öffnet sich nur mit einem Zugangscode. Der Besitzer erstellt Codes über <b>🔑 Codes</b> und schickt sie als Link –
          antippen, fertig. Der Code bleibt in dem Browser gespeichert, in dem du den Link geöffnet hast.
        </p>

        <p className="warn">
          Wichtig am iPad: Safari und ein Symbol auf dem Home-Bildschirm haben <b>getrennte Speicher</b>. Der Kurzbefehl öffnet
          Safari – richte deine Handschrift deshalb in Safari ein und mach danach eine Sicherung.
        </p>
        <h3>Aussehen</h3>
        <p>
          Oben unter <b>🎨 Design</b> wählst du ein Farbthema: Klassisch, Papier, Salbei, Lavendel, Nacht – oder Automatisch (hell
          am Tag, dunkel im Dunkelmodus deines iPads). Das ändert nur die App, nicht deine Seiten.
        </p>
        <p className="muted small">Goodnotes Helfer ist ein privates Hilfsprogramm und nicht von Goodnotes Ltd.</p>
        <p className="muted small">Demo-Schrift: „EMS Readability“ (SIL Open Font License). GoodNotes-Format nach den offenen Projekten InkLift, inkterop und parser-for-goodnotes (MIT).</p>
      </div>
    </div>
  );
}
