import { BookOpen, BookOpenText, Building2, Church, Images, LibraryBig, MonitorSmartphone, Presentation, Search, Settings, SlidersHorizontal, UserRound, Wifi, WifiOff, type LucideIcon } from 'lucide-react';
import { mediaUrl } from '../api';
import logo from '../assets/beamly-logo.svg';
import { useBible, useStore, useT, type Mode, type View } from '../store';
import { ProjectionToggle } from './ProjectionToggle';
import { SafeToggle } from './SafeToggle';

type NavKey = 'nav.services' | 'nav.library' | 'nav.bible' | 'nav.media' | 'nav.devices' | 'nav.profile' | 'nav.settings';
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
  { id: 'profile', icon: Church, key: 'nav.profile' },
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

/** Interruptor Voluntário / Operador, sempre à mão (muda a complexidade da interface, não é uma permissão). */
function ModeSwitch() {
  const t = useT();
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const opts: { id: Mode; icon: LucideIcon }[] = [{ id: 'volunteer', icon: UserRound }, { id: 'operator', icon: SlidersHorizontal }];
  return (
    <div className="side-mode" role="radiogroup" aria-label={t('mode.label')}>
      {opts.map(({ id, icon: I }) => (
        <button key={id} type="button" role="radio" aria-checked={mode === id} data-testid={`mode-${id}`} title={t(`mode.${id}.text`)} onClick={() => setMode(id)}>
          <I size={14} strokeWidth={1.75} aria-hidden /><span>{t(`mode.${id}`)}</span>
        </button>
      ))}
    </div>
  );
}

export function Sidebar() {
  const t = useT();
  const volunteer = useStore((s) => s.mode) === 'volunteer';
  const brand = useStore((s) => s.brand);
  const bible = useBible();
  const event = brand?.kind === 'event';
  const setView = useStore((s) => s.setView);
  const status = useStore((s) => s.status);
  const setQuickFind = useStore((s) => s.setQuickFind);
  const setQuickBible = useStore((s) => s.setQuickBible);
  const online = status === 'open';
  const mod = isMac() ? '⌘' : 'Ctrl+';
  const combos = useStore((s) => s.bindings.combos);
  return (
    <nav className="side" aria-label="Beamly">
      {isMac() && <div className="titlebar-drag" aria-hidden />}
      <div className="side-logo"><img src={logo} alt="Beamly" /></div>
      {brand && (brand.logo || brand.name) && (
        <button type="button" className="side-church" data-testid="side-church" title={brand.name} disabled={volunteer} onClick={() => setView('profile')}>
          {brand.logo && <img src={mediaUrl(brand.logo)} alt="" />}
          <span>{brand.name}</span>
        </button>
      )}

      {!volunteer && (
        <button type="button" className="side-search" onClick={() => setQuickFind(true)} data-testid="side-search" title={t('nav.search')}>
          <Search size={15} strokeWidth={1.75} aria-hidden />
          <span>{t('nav.search')}</span>
          <kbd className="kbd">{mod}{combos.quickFind.toUpperCase()}</kbd>
        </button>
      )}

      <div className="side-group" role="group">
        {(volunteer ? PRODUCTION.slice(0, 1) : PRODUCTION.filter((i) => bible || i.id !== 'bible')).map((i) => <NavButton key={i.id} item={i} />)}
      </div>
      {!volunteer && (
        <>
          <div className="side-sep" role="separator" />
          <div className="side-group" role="group">
            {SYSTEM.map((i) => <NavButton key={i.id} item={event && i.id === 'profile' ? { ...i, icon: Building2 } : i} />)}
          </div>
        </>
      )}

      <div className="side-actions">
        {bible && (
        <button type="button" className="btn side-btn" data-testid="quick-bible-open" title={t('qb.nav')} onClick={() => setQuickBible(true)}>
          <BookOpenText size={16} strokeWidth={1.75} aria-hidden />
          <span>{t('qb.nav')}</span>
          <kbd className="kbd">{mod}{combos.quickBible.toUpperCase()}</kbd>
        </button>
        )}
        <ProjectionToggle />
        {!volunteer && <SafeToggle />}
      </div>
      <ModeSwitch />
      <div className="side-status" role="status" data-online={online}>
        {online ? <Wifi size={14} strokeWidth={1.75} aria-hidden /> : <WifiOff size={14} strokeWidth={1.75} aria-hidden />}
        <span>{online ? t('conn.connected') : t('conn.reconnecting')}</span>
      </div>
    </nav>
  );
}
