import { useEffect, useState } from 'react';
import { api, type RemoteInfo } from '../api';
import { useT } from '../store';
import { NetworkScreensCard, OutlineCard, ScreensCard } from './Screens';
import { Page } from '../ui';
import { RemoteCard } from './RemoteCard';
import { StageCard } from './StageCard';

export function DevicesView() {
  const t = useT();
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  useEffect(() => { void api.remoteInfo().then(setInfo).catch(() => setInfo(null)); }, []);
  return (
    <Page title={t('nav.devices')} testId="devices-view">
      <div className="page-grid mb-3">
        <ScreensCard />
        <NetworkScreensCard />
        <OutlineCard />
      </div>
      <div className="page-masonry">
        <RemoteCard info={info} setInfo={setInfo} />
        <StageCard info={info} />
      </div>
    </Page>
  );
}
