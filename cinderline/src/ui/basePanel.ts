import type { Input } from '../input';
import type { StrikeKind } from '../sim/support';
import type { BaseKind } from '../sim/data';
import { MAX_WAYPOINTS } from '../sim/logistics';
import type { World } from '../sim/world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const UNITS: [string, string][] = [
  ['rifle_squad', 'Rifles'], ['recon_team', 'Recon'], ['rocket_team', 'Rockets'],
  ['scout_car', 'Scout car'], ['battle_tank', 'Tank'], ['engineer_squad', 'Engineers'], ['truck', 'Truck'],
  ['missile_team', 'Missiles'], ['drone', 'Drone'], ['gunship', 'Gunship'], ['bomber', 'Bomber'], ['transport', 'Transport'],
];
const PLACED: [Exclude<BaseKind, 'hq'>, string][] = [['mine', 'Mine'], ['pump', 'Pump'], ['cache', 'Cache'], ['pad', 'Pad'], ['turret', 'AA turret']];
const STRIKES: [StrikeKind, string, string][] = [['mortar', 'Mortar', 'KeyM'], ['artillery', 'Artillery', 'KeyN']];
const NAMES: Record<BaseKind, string> = { hq: 'Headquarters', mine: 'Alloy mine', pump: 'Fuel pump', cache: 'Supply cache', pad: 'Landing pad', turret: 'AA turret' };
const SHORT: Record<string, string> = { 'not enough alloy': 'need alloy', 'not enough fuel': 'need fuel', 'limit reached': 'at limit' };

function button(parent: HTMLElement, label: string, fn: () => void): { el: HTMLButtonElement; small: HTMLElement } {
  const el = document.createElement('button');
  el.type = 'button';
  const small = document.createElement('small');
  el.append(label, small);
  el.addEventListener('click', fn);
  parent.append(el);
  return { el, small };
}

/** Changes text only when it differs, so a frame costs no layout. */
function write(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** The stock readout, the HQ's shop, a site's route controls and the hint for either mode. */
export class BasePanel {
  private shop = $('base');
  private sitePanel = $('site');
  private site: number | null = null;
  private buys: { type: string; el: HTMLButtonElement; small: HTMLElement }[];
  private strikes: { kind: StrikeKind; el: HTMLButtonElement; small: HTMLElement }[];
  private places: { kind: Exclude<BaseKind, 'hq'>; el: HTMLButtonElement; small: HTMLElement }[];

  constructor(
    private world: World,
    private input: Input,
  ) {
    this.buys = UNITS.map(([type, label]) => ({
      type,
      ...button($('buy'), label, () => world.economy.buy(0, type)),
    }));
    this.places = PLACED.map(([kind, label]) => ({
      kind,
      ...button($('place'), label, () => {
        this.close();
        input.setPlacing(kind);
      }),
    }));
    this.strikes = STRIKES.map(([kind, label]) => ({
      kind,
      ...button($('strike'), label, () => this.aimStrike(kind, label)),
    }));
    window.addEventListener('keydown', (e) => {
      const strike = STRIKES.find(([, , key]) => key === e.code);
      if (strike && !e.repeat && !e.ctrlKey && !e.metaKey && !world.support.refusal(0, strike[0])) this.aimStrike(strike[0], strike[1]);
    });
    $('base-toggle').addEventListener('click', () => this.toggle());
    $('base-close').addEventListener('click', () => this.close());
    $('site-close').addEventListener('click', () => this.close());
    $('route-edit').addEventListener('click', () => this.site !== null && input.setRouting(this.site));
    $('route-auto').addEventListener('click', () => {
      input.cancelModes();
      if (this.site !== null) world.logistics.setRoute(this.site, []);
    });
    $('mode-done').addEventListener('click', () => input.finishMode());
    $('mode-cancel').addEventListener('click', () => input.cancelModes());
  }

  /** Closes the panel and asks for the spot to hit. */
  private aimStrike(kind: StrikeKind, label: string): void {
    const { world } = this;
    const def = world.tactics.strikes[kind];
    const r = def.spread + def.splash;
    this.close();
    this.input.setPicking({
      hint: `${label}: choose a spot your units can see`,
      preview: (at) => ({ x: at.x - r, y: at.y - r, w: r * 2, h: r * 2, reason: world.support.canCall(0, kind, at) }),
      commit: (at) => world.support.call(0, kind, at),
    });
  }

  /** The site whose route is on show. */
  get shownSite(): number | null {
    return this.input.routing?.site ?? this.site;
  }

  toggle(): void {
    if (this.shop.hidden) this.openShop();
    else this.close();
  }

  openShop(): void {
    this.input.cancelModes();
    this.close();
    $('help').hidden = true;
    this.shop.hidden = !this.world.economy.hq(0);
  }

  openSite(id: number): void {
    this.input.cancelModes();
    this.close();
    this.site = id;
    $('help').hidden = true;
    this.sitePanel.hidden = false;
  }

  close(): void {
    this.shop.hidden = true;
    this.sitePanel.hidden = true;
    this.site = null;
  }

  update(): void {
    const { world, input } = this;
    const { economy } = world;
    const stock = economy.teams[0];
    write($('alloy'), String(Math.floor(stock.alloy)));
    write($('fuel'), String(Math.floor(stock.fuel)));
    write($('ammo'), String(Math.floor(stock.ammo)));
    $('stocks').hidden = !economy.supplied(0);
    $('base-toggle').hidden = !economy.supplied(0);

    // A building that has fallen takes its panel with it.
    if (!economy.hq(0)) this.shop.hidden = true;
    if (this.site !== null && !economy.bases.has(this.site)) this.close();
    if (input.routing && !economy.bases.has(input.routing.site)) input.cancelModes();
    $('base-toggle').setAttribute('aria-pressed', String(!this.shop.hidden));

    if (!this.shop.hidden) {
      for (const b of this.buys) {
        const reason = economy.refusal(0, b.type);
        const { alloy, fuel } = world.unitDef(b.type).cost;
        b.el.disabled = reason !== null;
        write(b.small, reason ? SHORT[reason] ?? reason : `${alloy} alloy${fuel ? ` + ${fuel} fuel` : ''}`);
      }
      for (const p of this.places) {
        const { cost } = economy.def.bases[p.kind];
        const full = economy.full(0, p.kind);
        p.el.disabled = full || stock.alloy < cost;
        write(p.small, full ? 'at limit' : p.el.disabled ? 'need alloy' : `${cost} alloy`);
      }
      for (const s of this.strikes) {
        const reason = world.support.refusal(0, s.kind);
        const def = world.tactics.strikes[s.kind];
        s.el.disabled = reason !== null;
        write(s.small, reason === 'reloading' ? `ready in ${world.support.cooling(0, s.kind)} s`
          : reason === 'not enough ammo' ? 'need ammo'
          : reason ? SHORT[reason] ?? reason : `${def.alloy} alloy + ${def.ammo} ammo`);
      }
      const next = stock.queue[0];
      write($('queue'), next ? `Building ${world.unitDef(next.type).name} (${Math.ceil(next.left)} s)${stock.queue.length > 1 ? ` + ${stock.queue.length - 1} waiting` : ''}` : 'Nothing being built');
    }

    if (this.site !== null) {
      const site = economy.bases.get(this.site)!;
      const trucks = [...world.logistics.trucks.values()].filter((t) => t.site === site.id).length;
      const held = site.kind === 'cache' || site.kind === 'pad' ? ` · ${Math.floor(site.ammo)} ammo, ${Math.floor(site.fuel)} fuel` : '';
      const route = world.logistics.routes.has(site.id) ? 'your route' : 'automatic route';
      write($('site-title'), NAMES[site.kind]);
      write($('site-detail'), `${trucks} truck${trucks === 1 ? '' : 's'} · ${route}${held}`);
    }

    const hint = $('mode');
    const text = input.picking
      ? `${input.picking.hint}${input.placeReason ? ` · ${input.placeReason}` : ''}`
      : input.placing
      ? `${input.placing !== 'mine' && input.placing !== 'pump' ? `Choose open ground for the ${NAMES[input.placing].toLowerCase()}` : `Choose a ${input.placing === 'mine' ? 'white alloy' : 'orange fuel'} patch`}${input.placeReason ? ` · ${input.placeReason}` : ''}`
      : input.routing ? `Mark up to ${MAX_WAYPOINTS} points for the trucks (${input.routing.points.length})` : '';
    hint.hidden = !text;
    write($('mode-text'), text);
    $('mode-done').hidden = !input.routing && !input.picking?.repeat;
  }
}
