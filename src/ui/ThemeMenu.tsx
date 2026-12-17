// "Design": pick one of the colour themes; each card is a tiny preview drawn in that theme's colours.
import { useState } from 'react';
import { setTheme, storedTheme, THEMES, type ThemeChoice, type ThemeId } from './theme';

function Mini({ id }: { id?: ThemeId }) {
  const inner = (
    <>
      <i className="m-card" />
      <i className="m-line" style={{ top: 15, width: '38%' }} />
      <i className="m-line" style={{ top: 24, width: '50%' }} />
      <i className="m-line" style={{ top: 33, width: '30%' }} />
      <i className="m-accent" />
    </>
  );
  if (id) return <span className="theme-mini" data-theme={id}>{inner}</span>;
  return (
    <span className="theme-mini split">
      <span data-theme="klassisch">{inner}</span>
      <span data-theme="nacht">{inner}</span>
    </span>
  );
}

export function ThemeMenu({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState<ThemeChoice>(storedTheme);
  const pick = (c: ThemeChoice) => {
    setTheme(c);
    setCurrent(c);
  };
  const options: { id: ThemeChoice; name: string }[] = [...THEMES, { id: 'auto', name: 'Automatisch' }];
  return (
    <div className="menu card themes" onMouseLeave={onClose}>
      <div className="menu-title">
        Design
        <small>Automatisch: hell am Tag, dunkel wenn dein iPad im Dunkelmodus ist</small>
      </div>
      <div className="theme-grid">
        {options.map((o) => (
          <button key={o.id} className={`theme-card ${current === o.id ? 'on' : ''}`} onClick={() => pick(o.id)} aria-pressed={current === o.id}>
            <Mini id={o.id === 'auto' ? undefined : o.id} />
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}
