// Vector line art used as faint backgrounds on cards: craft, walkers, helmets, flagships and gear.
// Every drawing is in a 200 x 120 box and uses currentColor, so CSS sets the tint.
//   default shapes   outlined, lightly filled
//   class "l"        line only (no fill)
//   class "s"        solid detail (lenses, vents)
import { UNIT_BY_ID } from '../data/units.js';
import { ITEM_BY_ID } from '../data/gear.js';

// Draw the left half, get both.
const mir = (h) => `${h}<g transform="translate(200 0) scale(-1 1)">${h}</g>`;

// ---------- Starfighters ----------
const ball = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/><circle class="l" cx="${cx}" cy="${cy}" r="${Math.round(r * 0.55)}"/>
  <path class="l" d="M${cx - r * 0.55},${cy}H${cx + r * 0.55}M${cx},${cy - r * 0.55}V${cy + r * 0.55}M${cx - r * 0.39},${cy - r * 0.39}L${cx + r * 0.39},${cy + r * 0.39}M${cx + r * 0.39},${cy - r * 0.39}L${cx - r * 0.39},${cy + r * 0.39}"/>`;
const FIGHTERS = {
  // Front views.
  tie_ln: mir(`<path d="M28,6h9l4,54l-4,54h-9l-4,-54z"/><path d="M41,53L80,56V64L41,67z"/>`) + ball(100, 60, 22),
  tie_interceptor: mir(`<path d="M14,4h10l20,56l-20,56h-10l18,-56z"/><path class="l" d="M19,4l19,56l-19,56"/><path d="M44,54L82,57V63L44,66z"/>`) + ball(100, 60, 20),
  tie_bomber: mir(`<path d="M34,6h9v36l10,18l-10,18v36h-9v-36l-10,-18l10,-18z"/><path d="M53,54L68,56V64L53,66z"/>`)
    + `<circle cx="84" cy="60" r="17"/><circle class="l" cx="84" cy="60" r="8"/>` + ball(118, 60, 17) + `<path class="l" d="M84,43H118M84,77H118"/>`,
  tie_defender: (() => {
    const wing = `<path d="M70,4h60l6,9h-72z"/><path d="M96,13h8v32h-8z"/>`;
    return `${wing}<g transform="rotate(120 100 66)">${wing}</g><g transform="rotate(240 100 66)">${wing}</g>` + ball(100, 66, 19);
  })(),
  // Top view, nose to the right.
  gunboat: `<path d="M40,52H128L176,58V62L128,68H40L30,60z"/><path class="l" d="M128,52V68M150,55V65"/>
    <path d="M70,52L58,8H82L96,52z"/><path d="M70,68L58,112H82L96,68z"/><path d="M52,14H88V8H52z"/><path d="M52,106H88V112H52z"/>
    <path class="s" d="M24,55h8v10h-8z"/><path class="l" d="M88,11H104M88,109H104"/>`,
};

// ---------- Walkers and tanks (side views, facing left) ----------
const VEHICLES = {
  at_at: `<path d="M62,26H150L158,36V58H56V36z"/><path class="l" d="M74,26V58M138,26V58M56,44H158"/>
    <path d="M56,44H44V40H24L18,46V58L28,62H44V54H56z"/><path class="s" d="M22,48h10v4h-10z"/><path class="l" d="M8,56H22M8,60H24"/>
    <path d="M70,58h9l-3,24h-7z"/><path d="M68,82h9l5,22h-9z"/><path d="M64,104H90V112H60z"/>
    <path d="M92,58h8l2,22h-7z"/><path d="M94,80h8l-2,24h-8z"/><path d="M84,104H108V112H82z"/>
    <path d="M122,58h9l-3,24h-7z"/><path d="M120,82h9l5,22h-9z"/><path d="M116,104H142V112H112z"/>
    <path d="M142,58h8l3,22h-8z"/><path d="M145,80h8l-3,24h-8z"/><path d="M136,104H160V112H134z"/>`,
  at_st: `<path d="M70,12H122L130,22V46H112L104,54H88L80,46H64V22z"/><path class="s" d="M70,24h16v8h-16z"/><path class="l" d="M64,36H130M96,12V4H110V12"/>
    <path d="M64,38H48V44H64z"/><path class="l" d="M32,39H48M32,43H48"/><path d="M130,26h12v12h-12z"/>
    <path d="M90,54h12v8h-12z"/><path d="M92,62L122,74L118,82L88,70z"/><path d="M122,74L112,104H104L112,78z"/><path d="M92,104H122V112H86z"/>
    <path class="l" d="M96,62L70,78L82,104"/><path class="l" d="M64,104H90V112H58z"/>`,
  at_dp: `<path d="M60,22H132L140,34L128,48H104L98,56H86L82,48H66L52,36z"/><path class="s" d="M62,30h20v6h-20z"/><path class="l" d="M52,36H140"/>
    <path d="M66,42H20V47H68z"/><path class="l" d="M20,40V49"/>
    <path d="M88,56h10v8h-10z"/><path d="M90,64L124,72L122,80L88,72z"/><path d="M124,72L110,106H102L114,76z"/><path d="M90,106H120V112H84z"/>
    <path class="l" d="M92,64L64,76L78,106"/><path class="l" d="M60,106H86V112H54z"/>`,
  occupier: `<path d="M22,74H178L186,88L172,104H30L16,88z"/><circle class="l" cx="40" cy="89" r="9"/><circle class="l" cx="70" cy="89" r="9"/><circle class="l" cx="100" cy="89" r="9"/><circle class="l" cx="130" cy="89" r="9"/><circle class="l" cx="160" cy="89" r="9"/>
    <path d="M34,74V52H150L166,74z"/><path d="M52,52V36H108L118,52z"/><path d="M52,42H14V47H52z"/><path class="s" d="M60,40h18v6h-18z"/>
    <path d="M122,52V30H160V52z"/><path class="l" d="M122,41H160M141,30V52M34,63H158"/>`,
};

// ---------- Flagships (top views, bow to the left) ----------
const HULLS = {
  raider: `<path d="M16,60L96,48L150,26L170,30L160,50H182V70H160L170,90L150,94L96,72z"/><path class="l" d="M96,48V72M40,60H150"/>
    <path d="M132,52h18v16h-18z"/><path class="s" d="M182,54h6v12h-6z"/><path class="l" d="M150,26L138,10H158L170,30M150,94L138,110H158L170,90"/>`,
  arquitens: `<path d="M10,60L70,44H120L150,22H178V44L164,52V68L178,76V98H150L120,76H70z"/><path class="l" d="M30,60H164M70,44V76M120,44V76"/>
    <path d="M128,52h20v16h-20z"/><path class="s" d="M178,26h6v16h-6zM178,78h6v16h-6z"/><path class="l" d="M84,50h12M84,70h12"/>`,
  victory: `<path d="M8,60L176,16L186,26V94L176,104z"/><path class="l" d="M30,60H186M90,38L176,26M90,82L176,94"/>
    <path d="M132,46L160,42V78L132,74z"/><path d="M146,54h16v12h-16z"/><path class="s" d="M186,34h6v12h-6zM186,54h6v12h-6zM186,74h6v12h-6z"/>
    <path d="M110,22L132,10L140,20L118,30z"/><path d="M110,98L132,110L140,100L118,90z"/>`,
  imperial: `<path d="M4,60L182,10L190,20V100L182,110z"/><path class="l" d="M24,60H190M70,41L182,22M70,79L182,98"/>
    <path d="M118,44L160,38V82L118,76z"/><path d="M146,50h20v20h-20z"/><circle class="l" cx="158" cy="44" r="4"/><circle class="l" cx="158" cy="76" r="4"/>
    <path class="s" d="M190,32h6v14h-6zM190,53h6v14h-6zM190,74h6v14h-6z"/><path class="l" d="M60,60l8,-5v10z"/>`,
  executor: `<path d="M2,60L60,50L150,34L188,40L196,60L188,80L150,86L60,70z"/><path class="l" d="M20,60H196M60,50V70"/>
    <path d="M70,54L150,46L176,52V68L150,74L70,66z"/><path class="l" d="M84,53V67M98,51V69M112,50V70M126,49V71M140,48V72M154,48V72"/>
    <path d="M160,55h12v10h-12z"/><path class="s" d="M192,50h5v6h-5zM192,64h5v6h-5z"/>`,
};

// ---------- Helmets (front views) ----------
const dome = `<path d="M66,58C64,14 136,14 134,58L136,84C132,102 118,112 100,112C82,112 68,102 64,84z"/>`;
const aer = mir(`<path d="M68,94l8,-2l3,10l-8,3z"/>`);
const HELMETS = {
  stormtrooper: dome + `<path class="l" d="M66,46C80,40 120,40 134,46"/>` + mir(`<path class="s" d="M73,56L95,61L93,73L78,71z"/>`)
    + `<path class="s" d="M80,90Q100,79 120,90L116,96Q100,88 84,96z"/><path class="l" d="M96,74h8l2,8h-12z"/>` + aer,
  shock_trooper: dome + `<path class="l" d="M66,46C80,40 120,40 134,46"/>` + mir(`<path class="s" d="M73,56L95,61L93,73L78,71z"/>`)
    + `<path class="s" d="M80,90Q100,79 120,90L116,96Q100,88 84,96z"/><path class="s" d="M96,16h8v26h-8z"/><path class="l" d="M96,74h8l2,8h-12z"/>` + aer
    + mir(`<path d="M52,100L66,92L72,112H50z"/>`),
  heavy_weapons: dome + `<path class="l" d="M66,46C80,40 120,40 134,46"/>` + mir(`<path class="s" d="M73,56L95,61L93,73L78,71z"/>`)
    + `<path class="s" d="M80,90Q100,79 120,90L116,96Q100,88 84,96z"/><path class="l" d="M96,74h8l2,8h-12z"/>` + aer
    + `<path d="M128,96L152,90L160,114H132z"/><path class="l" d="M134,104H156"/>`,
  scout: `<path d="M68,56C66,14 134,14 132,56V70H68z"/><path class="s" d="M72,50H128V64H72z"/><path d="M76,70H124L118,100H82z"/>
    <path class="l" d="M88,78H112M88,86H112M68,42H132"/><path class="s" d="M94,100h12v8h-12z"/>` + mir(`<path d="M62,52h6v22h-6z"/>`),
  navy_trooper: `<path d="M70,50C70,12 130,12 130,50L150,92V104H126V66H74V104H50V92z"/><path class="l" d="M70,50H130M74,66V56H126V66"/>
    <path class="l" d="M82,66V96C88,108 112,108 118,96V66"/><path class="l" d="M90,78h6M104,78h6M94,96h12"/>`,
  death_trooper: `<path d="M68,56C66,8 134,8 132,56L134,88C130,104 118,114 100,114C82,114 70,104 66,88z"/><path class="l" d="M68,42C82,36 118,36 132,42"/>`
    + mir(`<path class="s" d="M76,54L94,58L93,66L80,65z"/><circle class="s" cx="82" cy="92" r="3"/><path class="l" d="M70,76L84,84V102"/>`)
    + `<path class="s" d="M92,74h16l-2,22h-12z"/><path class="l" d="M92,100h16"/>`,
  dark_trooper: `<path d="M100,8L134,28L140,72L122,110H78L60,72L66,28z"/><path class="l" d="M66,28L100,44L134,28M100,44V66"/>`
    + mir(`<path class="s" d="M72,58L96,70L94,78L74,68z"/><path class="l" d="M78,110L84,86L100,80"/>`) + `<path class="s" d="M94,92h12v10h-12z"/>`,
  // Environment kits.
  kit_arctic: `<path d="M66,56C64,14 136,14 134,56V66H66z"/><path d="M66,66H134L150,112H50z"/>` + mir(`<path class="s" d="M76,50h16l2,10h-18z"/>`)
    + `<path class="l" d="M66,44H134M100,66V112M84,66L74,112M116,66L126,112"/><path class="l" d="M92,74h16v12h-16z"/>`,
  kit_desert: dome + `<path class="l" d="M66,46C80,40 120,40 134,46"/>` + mir(`<path class="s" d="M73,56L95,61L93,73L78,71z"/>`)
    + `<path class="s" d="M80,90Q100,79 120,90L116,96Q100,88 84,96z"/>` + aer + `<path d="M36,92L64,84L70,114H34z"/><path class="l" d="M40,102H68"/>
    <path d="M140,70h22v40h-22z"/><path class="l" d="M140,84h22M151,60V70"/>`,
  kit_tropical: `<path d="M66,56C64,14 136,14 134,56L136,84C132,102 118,112 100,112C82,112 68,102 64,84z"/><path class="s" d="M70,52H130V62H108L104,80H96L92,62H70z"/>
    <path class="l" d="M66,42H134M82,90H118M86,98H114"/>` + mir(`<path d="M58,56h8v26h-8z"/>`) + `<path class="s" d="M92,18h16v14h-16z"/>`,
  kit_volcanic: dome + `<path class="l" d="M66,46C80,40 120,40 134,46"/>` + mir(`<path class="s" d="M73,56L95,61L93,73L78,71z"/><path class="l" d="M84,98C70,104 60,112 56,118M76,94C62,98 50,106 44,116"/>`)
    + `<path d="M84,84h32l-4,20h-24z"/><circle class="l" cx="92" cy="94" r="5"/><circle class="l" cx="108" cy="94" r="5"/>`,
  kit_swamp: `<path d="M60,48C62,22 138,22 140,48L144,54H56z"/><path class="l" d="M64,40H136"/><path d="M66,54H134V84C130,102 118,112 100,112C82,112 70,102 66,84z"/>`
    + mir(`<circle cx="84" cy="66" r="11"/><circle class="s" cx="84" cy="66" r="6"/>`) + `<path class="l" d="M95,66h10"/><circle cx="100" cy="94" r="12"/><circle class="l" cx="100" cy="94" r="6"/>
    <path class="l" d="M88,94H70M112,94H130"/>`,
  kit_vacuum: `<path d="M60,60C58,10 142,10 140,60V78H60z"/><path class="s" d="M70,40H130V66H70z"/><path d="M40,112L48,84L60,78H140L152,84L160,112z"/>
    <path class="l" d="M100,78V112M76,90h12M112,90h12M60,30H140"/>` + mir(`<path d="M50,44h10v24h-10z"/>`),
};

// ---------- Equipment ----------
const reticle = `<circle class="l" cx="100" cy="60" r="40"/><circle class="l" cx="100" cy="60" r="22"/><path class="l" d="M100,8V38M100,82V112M48,60H78M122,60H152"/><circle class="s" cx="100" cy="60" r="4"/>`;
const shield = `<path class="l" d="M30,104C30,20 170,20 170,104"/><path class="l" d="M52,104C52,48 148,48 148,104"/><path d="M84,104V84L100,74L116,84V104z"/><path class="l" d="M20,104H180"/>`;
const plates = `<path d="M30,20H98V56H30z"/><path d="M102,20H170V56H102z"/><path d="M30,60H98V100H30z"/><path d="M102,60H170V100H102z"/>`
  + mir(`<circle class="s" cx="38" cy="28" r="2"/><circle class="s" cx="38" cy="92" r="2"/><circle class="s" cx="90" cy="28" r="2"/><circle class="s" cx="90" cy="92" r="2"/>`);
const medic = `<path d="M30,26H170V100H30z"/><path class="l" d="M30,40H170M84,26V16H116V26"/><path class="s" d="M92,50h16v14h14v14h-14v14h-16v-14h-14v-14h14z"/>`;
const engines = `<path d="M30,34H110L124,44V76L110,86H30z"/><path class="l" d="M30,60H110M50,34V86M70,34V86"/><path d="M124,48h16v24h-16z"/>
  <path class="l" d="M148,52H186M148,60H192M148,68H186"/>`;
const blaster = (len, extra = '') => `<path d="M${130 - len},54H96V62H${130 - len}z"/><path d="M96,48H156L164,54V66H96z"/><path d="M132,66H146L142,96H128z"/>
  <path class="l" d="M122,66C122,78 132,78 132,70"/>${extra}`;
const GEAR = {
  e11: blaster(100, `<path d="M100,36H146V43H100z"/><path class="l" d="M108,43V48M138,43V48M30,50V66"/><path d="M106,66h12v10h-12z"/><path class="l" d="M96,70H40V66"/>`),
  dlt19: blaster(118, `<path d="M164,52H190V70H176L164,64z"/><path class="l" d="M40,62L30,92M48,62L58,92M20,58H12"/><path d="M104,40H140V46H104z"/><path class="l" d="M30,54V62M38,54V62M46,54V62"/>`),
  t21: blaster(116, `<path d="M164,50H192L188,76H172L164,64z"/><path class="l" d="M24,50V66M34,50V66M44,50V66M54,50V66M64,50V66M74,50V66"/><path d="M100,66h16v8h-16z"/>`),
  e11s: `<path d="M8,56H110V60H8z"/><path d="M110,50H158L166,56V66H110z"/><path d="M138,66H150L146,94H134z"/><path d="M96,32H160V42H96z"/><path class="l" d="M104,42V50M150,42V50M90,37H96M160,37H166"/>
    <path d="M166,54H192V68H180L166,64z"/><path class="l" d="M8,52V64"/>`,
  plx1: `<path d="M12,44H170V68H12z"/><path d="M170,40H190V72H170z"/><path class="l" d="M12,44L4,38V74L12,68M40,44V68M60,44V68"/><path d="M96,68H110L106,96H92z"/><path d="M80,30H128V44H80z"/>
    <path class="s" d="M132,50h28v12h-28z"/>`,
  d72w: `<path d="M10,52H96V60H10z"/><path d="M96,46H150L158,54V68H96z"/><path d="M128,68H142L138,96H124z"/><path d="M158,36H188V96H158z"/><path class="l" d="M158,52H188M158,80H188M10,48V64"/>
    <path class="l" d="M0,56C-2,44 -10,40 -6,30M4,50C4,40 12,38 8,28"/><path d="M60,60H84V72H60z"/>`,
  detonators: `<circle cx="100" cy="62" r="40"/><path d="M60,54H140V70H60z"/><path class="s" d="M88,57h24v10h-24z"/><path d="M90,14h20v10h-20z"/><path class="l" d="M72,34A40,40 0 0 1 128,34M72,90A40,40 0 0 0 128,90"/>`,
  bacta: medic,
  grapples: `<path class="l" d="M100,6V44"/><path d="M92,44h16v26h-16z"/><path class="l" d="M100,70V84M100,84C100,108 60,108 60,80M100,84C100,108 140,108 140,80M60,80L52,90M60,80L70,88M140,80L148,90M140,80L130,88"/>
    <circle class="l" cx="100" cy="12" r="6"/>`,
  shields: shield,
  uplink: `<path d="M40,30C40,90 110,96 132,74z"/><path class="l" d="M86,52L122,22"/><circle class="s" cx="124" cy="20" r="5"/><path class="l" d="M92,84L84,108M110,84L122,108M70,108H136"/>
    <path class="l" d="M140,34A26,26 0 0 1 150,60M152,24A42,42 0 0 1 168,62"/>`,
  linked_cannons: `<path d="M10,36H130V46H10z"/><path d="M10,74H130V84H10z"/><path d="M130,30H184V90H130z"/><path class="l" d="M130,60H184M150,30V90M24,32V50M24,70V88M40,36V46M40,74V84"/>`,
  concussion: `<path d="M10,60L40,46H150V74H40z"/><path d="M150,46L186,28V92L150,74z"/><path class="l" d="M60,46V74M72,46V74M150,60H186"/><path class="s" d="M24,56h10v8h-10z"/>`,
  ion_cannons: `<path d="M10,54H110V66H10z"/><path d="M110,40H180V80H110z"/><path class="l" d="M30,44V76M50,44V76M70,44V76M90,44V76M110,60H180"/><circle class="l" cx="150" cy="60" r="12"/>`,
  proton_bombs: `<path d="M100,112C76,96 72,62 80,40H120C128,62 124,96 100,112z"/><path d="M80,40L66,10H134L120,40z"/><path class="l" d="M100,10V40M84,58H116M82,72H118"/>`,
  solar_panels: `<path d="M100,6L160,36V84L100,114L40,84V36z"/><path class="l" d="M100,6V114M40,36L160,84M160,36L40,84M70,21V99M130,21V99"/><path d="M90,50h20v20h-20z"/>`,
  deflectors: `<circle cx="100" cy="60" r="18"/><circle class="l" cx="100" cy="60" r="34"/><circle class="l" cx="100" cy="60" r="50"/><path class="l" d="M100,2V18M100,102V118M42,60H58M142,60H158"/>`,
  titanium_hull: `<circle cx="100" cy="60" r="46"/><circle class="l" cx="100" cy="60" r="22"/><path class="l" d="M100,14V38M100,82V106M54,60H78M122,60H146M68,28L84,44M132,28L116,44M68,92L84,76M132,92L116,76"/>`,
  targeting: reticle,
  ion_boosters: `<circle cx="64" cy="60" r="34"/><circle cx="136" cy="60" r="34"/><circle class="l" cx="64" cy="60" r="20"/><circle class="l" cx="136" cy="60" r="20"/><circle class="s" cx="64" cy="60" r="8"/><circle class="s" cx="136" cy="60" r="8"/>`,
  jammers: `<path d="M92,60h16v48h-16z"/><path d="M80,44h40v16h-40z"/><path class="l" d="M70,36A40,40 0 0 1 130,36M56,24A60,60 0 0 1 144,24M42,12A80,80 0 0 1 158,12M76,108H124"/>`,
  ejection: `<path d="M70,50H106V92H130V104H70z"/><path d="M74,26H102V50H74z"/><path class="l" d="M150,96V20M150,20L138,36M150,20L162,36M56,104H140"/>`,
  heavy_lasers: `<path d="M8,40H120V50H8z"/><path d="M8,70H120V80H8z"/><path d="M120,30H170L186,46V74L170,90H120z"/><path class="l" d="M20,36V54M20,66V84M120,60H186"/><circle class="l" cx="150" cy="60" r="12"/>`,
  grenade_launchers: `<path d="M20,40H110V80H20z"/><path d="M110,30H180V90H110z"/><path class="l" d="M20,60H110M50,40V80M80,40V80"/><circle class="s" cx="145" cy="60" r="12"/><path class="l" d="M12,46V74"/>`,
  siege_cannons: `<path d="M4,48H120V72H4z"/><path d="M120,34H178L192,48V72L178,86H120z"/><path class="l" d="M4,44V76M30,48V72M120,60H192"/><path d="M130,86H170L178,108H122z"/>`,
  durasteel: plates,
  ablative: `<path d="M30,16H170L158,48H42z"/><path d="M42,52H158L150,80H50z"/><path d="M50,84H150L140,108H60z"/><path class="l" d="M100,16V48M76,52V80M124,52V80M100,84V108"/>`,
  adv_sensors: reticle,
  actuators: `<circle cx="100" cy="60" r="26"/><circle class="l" cx="100" cy="60" r="10"/><path d="M92,6h16v28h-16z"/><path d="M92,86h16v28h-16z"/><path class="l" d="M74,60H40M126,60H160M82,42L60,20M118,78L140,100"/>`,
  repair_droids: `<path d="M70,40C70,6 130,6 130,40V92H70z"/><path class="s" d="M84,30h14v10h-14z"/><circle class="l" cx="114" cy="35" r="6"/><path class="l" d="M70,54H130M84,64H116M84,74H116"/>
    <path d="M56,50H70V104H50z"/><path d="M130,50H144L150,104H130z"/><path class="l" d="M92,92V110H108V92"/>`,
  custom_blaster: `<path d="M30,44H120V56H30z"/><path d="M110,38H160L168,46V62H110z"/><path d="M138,62H156L150,100H132z"/><path class="l" d="M124,62C124,76 138,76 138,68M30,40V60M50,44V56"/><path d="M116,26H150V34H116z"/>`,
  electrostaff: `<path d="M20,57H180V63H20z"/><path d="M14,52H50V68H14z"/><path d="M150,52H186V68H150z"/><path class="l" d="M6,46L14,56M4,60H12M6,74L14,64M194,46L186,56M196,60H188M194,74L186,64M84,52V68M116,52V68"/>`,
  kyber_red: `<path d="M100,4L128,40L112,112H88L72,40z"/><path class="l" d="M72,40H128M100,4V112M88,112L100,40L112,112"/><path class="l" d="M50,30L60,40M150,30L140,40M44,64H58M156,64H142"/>`,
  armorweave: `<path d="M76,10H124L132,24L170,112H30L68,24z"/><path class="l" d="M100,24V112M68,24H132M84,40L60,112M116,40L140,112"/><circle class="s" cx="100" cy="24" r="5"/>`,
  beskar_alloy: `<path d="M56,14H144L160,40L140,104H60L40,40z"/><path class="l" d="M100,14V104M56,14L100,44L144,14M48,62H152"/><path class="s" d="M92,52h16v16h-16z"/>`,
  personal_shield: shield,
  bacta_injector: `<path d="M40,50H140V70H40z"/><path d="M140,54H164V66H140z"/><path class="l" d="M164,60H194M40,60H16M16,46V74M60,50V70M80,50V70M100,50V70"/><path class="s" d="M106,54h30v12h-30z"/>`,
  jetpack: `<path d="M56,20H92V84H56z"/><path d="M108,20H144V84H108z"/><path d="M92,34H108V70H92z"/><path d="M62,84H86L80,98H68z"/><path d="M114,84H138L132,98H120z"/><path d="M92,6h16v28h-16z"/>
    <path class="l" d="M70,102V116M78,102V112M122,102V116M130,102V112"/>`,
  holo_tactical: `<path d="M40,96H160L150,108H50z"/><path class="l" d="M52,96L30,20H170L148,96"/><path class="l" d="M50,40H150M56,60H144M100,20V96M70,20L78,96M130,20L122,96"/><circle class="s" cx="112" cy="50" r="4"/><circle class="s" cx="84" cy="70" r="4"/>`,
};
// Items that share a drawing with something else.
const GEAR_ALIAS = { plastoid: 'stormtrooper', assault_plate: 'shock_trooper', recon_shell: 'scout' };

const wrap = (inner, cls = '') => `<svg class="art ${cls}" viewBox="-12 0 224 120" aria-hidden="true" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;

export function unitArt(type) {
  const inner = FIGHTERS[type] || VEHICLES[type] || HELMETS[type] || (UNIT_BY_ID[type] && UNIT_BY_ID[type].arm === 'infantry' ? HELMETS.stormtrooper : '');
  return inner ? wrap(inner, 'a-unit') : '';
}
export function hullArt(id) { return HULLS[id] ? wrap(HULLS[id], 'a-hull') : ''; }
export function itemArt(it) {
  const base = ITEM_BY_ID[it && it.base]; if (!base) return '';
  const inner = GEAR[base.id] || HELMETS[base.id] || HELMETS[GEAR_ALIAS[base.id]] || '';
  return inner ? wrap(inner, 'a-item') : '';
}
// Everything, for the gallery in the Codex and for tests.
export const ART = { FIGHTERS, VEHICLES, HULLS, HELMETS, GEAR };
export const artSvg = (inner) => wrap(inner);
