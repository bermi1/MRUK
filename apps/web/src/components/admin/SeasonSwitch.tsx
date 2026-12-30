import { fmtDateTime } from '@bt/core';
import { setSeasonAction } from '@/app/actions/admin';
import type { Season, SeasonBrand, SeasonState } from '@/server/season';
import { ActBtn } from './ActBtn';
import { Pill } from './ui';

const NAME: Record<SeasonBrand, string> = { mruk: 'Mr UK', skywood: 'Skywood' };
const THEME: Record<Season, { name: string; effect: string }> = {
  christmas: { name: 'Christmas', effect: 'Customers will see the festive look within a minute.' },
  newyear: { name: 'New Year', effect: 'The home page opens with the countdown to 2027 within a minute, and changes to the greeting at midnight.' },
};

/** Settings › Seasonal theme: Christmas, New Year or off, per brand (settings permission, confirm, audit-logged). One theme at a time. */
export function SeasonSwitch({ states, brands }: { states: Record<SeasonBrand, SeasonState>; brands: SeasonBrand[] }) {
  if (!brands.length) return null;
  return (
    <section className="ad-card" id="season" data-testid="season-settings">
      <h2 className="ad-h">Seasonal theme</h2>
      <p className="ad-sub">Christmas dresses the store in its own brand colours (hat on the logo, greeting, garland, lights and a gift guide). New Year opens the home page with a countdown to midnight on 31 December, then the New Year greeting. Prices, offers and products do not change. Shows on the store within a minute; no redeploy.</p>
      <div style={{ marginTop: 6 }}>
        {brands.map((b) => {
          const on = states[b].theme;
          return (
            <div key={b} className="ad-plrow" data-testid={`season-${b}`} data-state={on ?? 'off'}>
              <span className="ad-plrow-txt">
                <b>{NAME[b]}</b>
                <span>
                  Seasonal theme: <Pill cls={on ? 'pill-green' : 'pill-grey'}>{on ? THEME[on].name : 'Off'}</Pill>
                </span>
                <small>{states[b].at ? `Changed by ${states[b].updatedBy || 'system'} · ${fmtDateTime(new Date(states[b].at))}` : 'Never switched on (default off)'}</small>
              </span>
              <span className="ad-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {(Object.keys(THEME) as Season[])
                  .filter((s) => s !== on)
                  .map((s) => (
                    <ActBtn key={s} action={setSeasonAction.bind(null, b, s)} className="ad-btn sm" label={`${NAME[b]}: turn on ${THEME[s].name}`} confirm={`Turn ON the ${THEME[s].name} theme for ${NAME[b]}? ${on ? `It replaces ${THEME[on].name}. ` : ''}${THEME[s].effect}`} showOk>
                      Turn on {THEME[s].name}
                    </ActBtn>
                  ))}
                {on && (
                  <ActBtn action={setSeasonAction.bind(null, b, null)} className="ad-btn sm" label={`${NAME[b]}: turn off ${THEME[on].name}`} confirm={`Turn OFF the ${THEME[on].name} theme for ${NAME[b]}? The store goes back to its usual look.`} showOk>
                    Turn off
                  </ActBtn>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
