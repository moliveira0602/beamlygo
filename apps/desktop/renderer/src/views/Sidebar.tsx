import { BookOpen, BookOpenText, Images, LibraryBig, MonitorSmartphone, Presentation, Search, Settings, Wifi, WifiOff, type LucideIcon } from 'lucide-react';
import logo from '../assets/beamly-logo.svg';
import { useStore, useT, type View } from '../store';
import { ProjectionToggle } from './ProjectionToggle';
import { SafeToggle } from './SafeToggle';

type NavKey = 'nav.services' | 'nav.library' | 'nav.bible' | 'nav.media' | 'nav.devices' | 'nav.settings';
interface Item { id: View; icon: LucideIcon; key: NavKey }

/** Produção (o que se prepara e projeta) separada do Sistema (ligações e definições). */
const PRODUCTION: Item[] = [
  { id: 'services', icon: Presentation, key: 'nav.services' },
  { id: 'library', icon: LibraryBig, key: 'nav.library' },
  { id: 'bible', icon: BookOpen, key: 'nav.bible' },
  { id: 'media', icon: Images, key: 'nav.media' },
];
const SYSTEM: Item[] = [
  { id: 'devices', icon: MonitorSmartphone, key: 'nav.devices' },
  { id: 'settings', icon: Settings, key: 'nav.settings' },
];

const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;
const isMac = () => window.beamly?.platform === 'darwin';

function NavButton({ item }: { item: Item }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const t = useT();
  const active = view === item.id;
  const Icon = item.icon;
  return (
    <button type="button" className="nav-item" data-active={active} aria-current={active ? 'page' : undefined} onClick={() => setView(item.id)} data-testid={`nav-${item.id}`} title={t(item.key)}>
      <Icon {...ICON} />
      <span>{t(item.key)}</span>
    </button>
  );
}

export function Sidebar() {
  const t = useT();
  const status = useStore((s) => s.status);
  const setQuickFind = useStore((s) => s.setQuickFind);
  const setQuickBible = useStore((s) => s.setQuickBible);
  const online = status === 'open';
  const mod = isMac() ? '⌘' : 'Ctrl+';
  return (
    <nav className="side" aria-label="Beamly">
      {isMac() && <div className="titlebar-drag" aria-hidden />}
      <div className="side-logo"><img src={logo} alt="Beamly" /></div>

      <button type="button" className="side-search" onClick={() => setQuickFind(true)} data-testid="side-search" title={t('nav.search')}>
        <Search size={15} strokeWidth={1.75} aria-hidden />
        <span>{t('nav.search')}</span>
        <kbd className="kbd">{mod}K</kbd>
      </button>

      <div className="side-group" role="group">
        {PRODUCTION.map((i) => <NavButton key={i.id} item={i} />)}
      </div>
      <div className="side-sep" role="separator" />
      <div className="side-group" role="group">
        {SYSTEM.map((i) => <NavButton key={i.id} item={i} />)}
      </div>

      <div className="side-actions">
        <button type="button" className="btn side-btn" data-testid="quick-bible-open" title={t('qb.nav')} onClick={() => setQuickBible(true)}>
          <BookOpenText size={16} strokeWidth={1.75} aria-hidden />
          <span>{t('qb.nav')}</span>
          <kbd className="kbd">{mod}B</kbd>
        </button>
        <ProjectionToggle />
        <SafeToggle />
      </div>
      <div className="side-status" role="status" data-online={online}>
        {online ? <Wifi size={14} strokeWidth={1.75} aria-hidden /> : <WifiOff size={14} strokeWidth={1.75} aria-hidden />}
        <span>{online ? t('conn.connected') : t('conn.reconnecting')}</span>
      </div>
    </nav>
  );
}
