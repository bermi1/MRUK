import { fmtDateTime } from '@bt/core';
import { setSeasonAction } from '@/app/actions/admin';
import type { SeasonBrand, SeasonState } from '@/server/season';
import { ActBtn } from './ActBtn';
import { Pill } from './ui';

const NAME: Record<SeasonBrand, string> = { mruk: 'Mr UK', skywood: 'Skywood' };

/** Settings › Seasonal theme: Christmas On/Off per brand (settings permission, confirm, audit-logged). */
export function SeasonSwitch({ states, brands }: { states: Record<SeasonBrand, SeasonState>; brands: SeasonBrand[] }) {
  if (!brands.length) return null;
  return (
    <section className="ad-card" id="season" data-testid="season-settings">
      <h2 className="ad-h">Seasonal theme</h2>
      <p className="ad-sub">Christmas dresses the store in gold accents (header mark, greeting, lights, snow on the home hero and a gift guide). Prices, offers and products do not change. Shows on the store within a minute; no redeploy.</p>
      <div style={{ marginTop: 6 }}>
        {brands.map((b) => {
          const on = states[b].theme === 'christmas';
          return (
            <div key={b} className="ad-plrow" data-testid={`season-${b}`} data-state={on ? 'on' : 'off'}>
              <span className="ad-plrow-txt">
                <b>{NAME[b]}</b>
                <span>
                  Seasonal theme: Christmas <Pill cls={on ? 'pill-green' : 'pill-grey'}>{on ? 'On' : 'Off'}</Pill>
                </span>
                <small>{states[b].at ? `Changed by ${states[b].updatedBy || 'system'} · ${fmtDateTime(new Date(states[b].at))}` : 'Never switched on (default off)'}</small>
              </span>
              <span className="ad-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <ActBtn
                  action={setSeasonAction.bind(null, b, !on)}
                  className="ad-btn sm"
                  label={`${NAME[b]}: Christmas theme ${on ? 'On' : 'Off'}. ${on ? 'Turn off' : 'Turn on'}`}
                  confirm={on ? `Turn OFF the Christmas theme for ${NAME[b]}? The store goes back to its usual look.` : `Turn ON the Christmas theme for ${NAME[b]}? Customers will see the festive look within a minute.`}
                  showOk
                >
                  {on ? 'Turn off' : 'Turn on'}
                </ActBtn>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
