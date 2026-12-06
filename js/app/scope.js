// Which save a screen works on. Most screens work on the main save; Deep Strike works on the run
// (save.run), a small save of the same shape with its own units, heroes and gear. A scope says
// where that save is, which clock its timers run on, and which server actions change it.
//
// The main save's clock is server time in ms. A run's clock is the mission number (run.step): a
// member is out while out > step, a hero wounded while woundedUntil > step.
//
// Screens pass a scope by putting it on their ctx: { ...ctx, sc: RUN }. No sc means MAIN.
import * as G from './state.js';

export const MAIN = {
  id: 'main', isRun: false,
  save: () => G.state(),
  clock: () => G.now(),
  act: { deploy: 'deploy', equip: 'equip', unequip: 'unequip', autoEquip: 'autoEquip', assignHero: 'assignHero' },
  home: 'orders', homeName: 'Orders', armory: 'armory',
};

export const RUN = {
  id: 'run', isRun: true,
  save: () => (G.state() && G.state().run) || null,
  clock: () => { const r = RUN.save(); return r ? r.step : 0; },
  act: { deploy: 'runDeploy', equip: 'runEquip', unequip: 'runUnequip', autoEquip: 'runAutoEquip', assignHero: 'runAssignHero' },
  home: 'strike', homeName: 'Deep Strike', armory: null,
};

export const scopeOf = (ctx) => (ctx && ctx.sc) || MAIN;

// Deep Strike screen state that has to survive a route change (the battle report sends you here).
export const strikeView = { summary: false };
