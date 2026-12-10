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
        <p className="warn">
          Wichtig am iPad: Safari und ein Symbol auf dem Home-Bildschirm haben <b>getrennte Speicher</b>. Der Kurzbefehl öffnet
          Safari – richte deine Handschrift deshalb in Safari ein und mach danach eine Sicherung.
        </p>
        <p className="muted small">Demo-Schrift: „EMS Readability“ (SIL Open Font License). GoodNotes-Format nach den offenen Projekten InkLift, inkterop und parser-for-goodnotes (MIT).</p>
      </div>
    </div>
  );
}
