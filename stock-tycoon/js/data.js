// Fictional world data for Corner Desk. Every company, person and place is invented.
(function (root) {
  const CD = (root.CD = root.CD || {});

  const SECTORS = {
    tech: 'Tech', energy: 'Energy', health: 'Health', food: 'Food',
    transport: 'Transport', finance: 'Finance', retail: 'Retail',
    leisure: 'Leisure', industry: 'Industry'
  };

  const TAGS = { fossil: 'fossil fuels', gambling: 'gambling', spirits: 'liquor' };

  // beta: how hard it follows the market. vol: own weekly noise. div: yearly yield.
  const COMPANIES = [
    { id: 'QBT', name: 'Quillbyte', sector: 'tech', price: 84, beta: 1.35, vol: 0.038, div: 0, growth: 0.0026, blurb: 'Makes writing software that finishes your sentences, sometimes correctly.' },
    { id: 'NMB', name: 'Nimbus Loom', sector: 'tech', price: 41, beta: 1.5, vol: 0.048, div: 0, growth: 0.003, blurb: 'Weaves weather data into forecasts for farmers and ferry captains.' },
    { id: 'TDW', name: 'Tidewell Power', sector: 'energy', price: 56, beta: 0.6, vol: 0.02, div: 0.046, growth: 0.0012, blurb: 'Tidal turbines under the harbor. Dull, wet, dependable.' },
    { id: 'EMB', name: 'Emberoak Fuels', sector: 'energy', price: 63, beta: 0.9, vol: 0.032, div: 0.055, growth: 0.0009, tags: ['fossil'], blurb: 'Coal and lamp oil. Pays well and nobody brags about owning it.' },
    { id: 'MRW', name: 'Marrowgate Labs', sector: 'health', price: 112, beta: 1.0, vol: 0.052, div: 0, growth: 0.0027, blurb: 'Drug research. One trial result can double or halve a week.' },
    { id: 'SFN', name: 'Sunfern Clinics', sector: 'health', price: 48, beta: 0.65, vol: 0.02, div: 0.024, growth: 0.0016, blurb: 'Neighborhood clinics with very comfortable waiting rooms.' },
    { id: 'CRM', name: 'Crumbwise', sector: 'food', price: 29, beta: 0.55, vol: 0.019, div: 0.038, growth: 0.0012, blurb: 'Bread for half the city. People buy bread in any market.' },
    { id: 'BRN', name: 'Brinewater Catch', sector: 'food', price: 22, beta: 0.7, vol: 0.033, div: 0.03, growth: 0.0014, blurb: 'Fishing fleet and cannery. Lives and dies by the season.' },
    { id: 'PLC', name: 'Pelican Freight', sector: 'transport', price: 37, beta: 1.15, vol: 0.03, div: 0.021, growth: 0.0017, blurb: 'Cargo ships with a pelican painted on every funnel.' },
    { id: 'CBR', name: 'Cobalt Railway', sector: 'transport', price: 95, beta: 0.85, vol: 0.022, div: 0.033, growth: 0.0014, blurb: 'The blue trains. Older than most of their passengers.' },
    { id: 'LTN', name: 'Lanternbank', sector: 'finance', price: 71, beta: 1.2, vol: 0.026, div: 0.034, growth: 0.0016, blurb: 'The bank with the lamp in the window. Likes higher rates.' },
    { id: 'THS', name: 'Thistle & Vane', sector: 'retail', price: 33, beta: 1.05, vol: 0.029, div: 0.027, growth: 0.0014, blurb: 'Department stores. Christmas makes or breaks the year.' },
    { id: 'PPK', name: 'Pocketpost', sector: 'retail', price: 18, beta: 1.4, vol: 0.05, div: 0, growth: 0.0029, blurb: 'Delivers anything small in under an hour, at a loss for now.' },
    { id: 'MPR', name: 'Moonpier Resorts', sector: 'leisure', price: 45, beta: 1.3, vol: 0.033, div: 0.018, growth: 0.0018, tags: ['gambling'], blurb: 'Seaside hotels, card rooms and a very bright Ferris wheel.' },
    { id: 'GGW', name: 'Gigglewick Games', sector: 'leisure', price: 26, beta: 1.1, vol: 0.046, div: 0, growth: 0.0026, blurb: 'Board games and wind-up toys. Hits are huge, flops are loud.' },
    { id: 'CPS', name: 'Copperstill', sector: 'food', price: 58, beta: 0.6, vol: 0.022, div: 0.042, growth: 0.0013, tags: ['spirits'], blurb: 'Harbor rum, aged in barrels older than the railway.' },
    { id: 'ANV', name: 'Anvilry Works', sector: 'industry', price: 52, beta: 1.2, vol: 0.029, div: 0.028, growth: 0.0015, blurb: 'Cranes, anchors and bridge steel. Booms when the city builds.' },
    { id: 'STC', name: 'Stonecrest', sector: 'industry', price: 39, beta: 1.0, vol: 0.026, div: 0.036, growth: 0.0013, blurb: 'Quarries and brickworks. Slow money, solid money.' }
  ];

  // Funds sit beside the stocks: diversified, calmer, no single-name limit.
  const FUNDS = [
    { id: 'HVX', name: 'Harbor 18 Index', sector: 'fund', price: 100, div: 0.022, blurb: 'A slice of every company on the exchange, sin stocks included.', tags: ['fossil', 'gambling', 'spirits'] },
    { id: 'GRN', name: 'Clean Harbor Fund', sector: 'fund', price: 50, div: 0.02, blurb: 'The index with no fossil fuels, gambling or liquor.' },
    { id: 'BND', name: 'City Bonds', sector: 'bond', price: 25, div: 0.045, blurb: 'Loans to the city. Small, steady, and they dip when rates rise.' }
  ];

  // risk 1 cautious .. 5 daring. goal = gain over the contract. maxDrop = drawdown they can stomach.
  const CLIENTS = [
    { key: 'rosa', name: 'Rosa Quint', tier: 0, risk: 2, weeks: 12, goal: 0.04, maxDrop: 0.07, money: 24000, ban: [], want: 'a second oven for the bakery', hello: 'Flour I understand. Shares I do not. Look after it for me.' },
    { key: 'otto', name: 'Otto Brandvold', tier: 0, risk: 1, weeks: 12, goal: 0.025, maxDrop: 0.04, money: 31000, ban: ['gambling'], want: 'a quiet retirement from the ferries', hello: 'Forty years of rough water. I want none of it in my savings.' },
    { key: 'june', name: 'June Okafor', tier: 0, risk: 4, weeks: 12, goal: 0.09, maxDrop: 0.16, money: 15000, ban: ['fossil'], want: 'a down payment on a studio', hello: 'I am young, I can take a bump. No coal, though.' },
    { key: 'dario', name: 'Dario Fennimore', tier: 0, risk: 3, weeks: 14, goal: 0.07, maxDrop: 0.11, money: 27000, ban: [], want: 'a food cart, then a second food cart', hello: 'Steady is good. Steady and a bit more is better.' },
    { key: 'mabel', name: 'Mabel Thorne', tier: 1, risk: 2, weeks: 16, goal: 0.06, maxDrop: 0.08, money: 68000, ban: ['spirits', 'gambling'], want: 'a new roof for the lending library', hello: 'This is the library fund. Nothing I could not print in the newsletter.' },
    { key: 'kip', name: 'Kip Aldana', tier: 1, risk: 5, weeks: 12, goal: 0.14, maxDrop: 0.25, money: 22000, ban: [], want: 'a racing skiff', hello: 'Boring is the only thing I cannot afford.' },
    { key: 'sol', name: 'Sol Marchetti', tier: 1, risk: 3, weeks: 16, goal: 0.09, maxDrop: 0.12, money: 54000, ban: ['fossil'], want: 'seed money for a community garden', hello: 'Grow it like a garden. No shortcuts, no smoke.' },
    { key: 'ines', name: 'Ines Valkenburg', tier: 1, risk: 4, weeks: 18, goal: 0.13, maxDrop: 0.18, money: 45000, ban: [], want: 'to open a second violin workshop', hello: 'I take careful risks. Please do the same.' },
    { key: 'guild', name: 'Ropemakers Guild', tier: 2, risk: 2, weeks: 20, goal: 0.08, maxDrop: 0.08, money: 160000, ban: ['gambling'], want: 'the widows and orphans fund', hello: 'Thirty-one members voted to trust you. Twelve voted against.' },
    { key: 'vera', name: 'Vera Castellane', tier: 2, risk: 5, weeks: 16, goal: 0.2, maxDrop: 0.24, money: 90000, ban: [], want: 'to buy back the family lighthouse', hello: 'My last broker was timid. He is now a former broker.' },
    { key: 'amir', name: 'Dr. Amir Solheim', tier: 2, risk: 3, weeks: 20, goal: 0.11, maxDrop: 0.12, money: 125000, ban: ['spirits'], want: 'a free clinic on the east dock', hello: 'First, do no harm. I mean that about my money too.' },
    { key: 'pearl', name: 'Pearl & Hugo Ashby', tier: 2, risk: 3, weeks: 24, goal: 0.13, maxDrop: 0.13, money: 110000, ban: ['fossil', 'gambling'], want: 'college for three grandchildren', hello: 'She reads every statement. He only reads the total.' },
    { key: 'mayor', name: 'City Pension Board', tier: 3, risk: 2, weeks: 26, goal: 0.1, maxDrop: 0.08, money: 420000, ban: ['gambling', 'spirits'], want: 'pensions for every lamplighter', hello: 'You will be audited. Cheerfully, but thoroughly.' },
    { key: 'lux', name: 'Countess Lux Merivale', tier: 3, risk: 4, weeks: 20, goal: 0.18, maxDrop: 0.18, money: 300000, ban: [], want: 'an opera house nobody asked for', hello: 'Astonish me, darling. But do not alarm me.' },
    { key: 'found', name: 'Saltmarsh Foundation', tier: 3, risk: 3, weeks: 26, goal: 0.15, maxDrop: 0.12, money: 520000, ban: ['fossil', 'gambling', 'spirits'], want: 'a century of protecting the marsh', hello: 'Clean money only. We check.' }
  ];

  // Rumors: {c} company, {s} sector. dir = price direction if true.
  const RUMORS = [
    { dir: 1, size: 0.11, sectors: ['tech'], text: '{c} is about to land a city-wide contract', yes: '{c} signs the city contract', no: 'City says no deal with {c}' },
    { dir: 1, size: 0.14, sectors: ['health'], text: 'Early word: {c}’s new tonic passed its trial', yes: '{c} trial succeeds', no: '{c} trial misses its mark' },
    { dir: -1, size: 0.13, sectors: ['health'], text: 'Nurses say {c} has a problem with its latest batch', yes: '{c} recalls a batch', no: '{c} batch cleared by inspectors' },
    { dir: 1, size: 0.09, sectors: ['transport'], text: '{c} may win the northern mail route', yes: '{c} wins the mail route', no: 'Mail route stays put, {c} passed over' },
    { dir: -1, size: 0.1, sectors: ['transport', 'industry'], text: 'Workers at {c} are meeting about a strike', yes: 'Strike halts {c}', no: '{c} workers settle early' },
    { dir: 1, size: 0.12, text: 'Someone large is quietly buying up {c}', yes: 'Takeover bid for {c} announced', no: 'No bidder for {c} after all' },
    { dir: -1, size: 0.11, text: 'A clerk hints that {c}’s books do not add up', yes: '{c} restates its accounts', no: 'Auditors clear {c}' },
    { dir: -1, size: 0.09, text: 'The founder of {c} has been seen packing a trunk', yes: '{c} founder resigns suddenly', no: '{c} founder was only on holiday' },
    { dir: 1, size: 0.1, sectors: ['leisure', 'retail'], text: 'Queues around the block expected for {c}’s new line', yes: '{c} sells out in a day', no: '{c} launch draws a thin crowd' },
    { dir: -1, size: 0.1, sectors: ['food'], text: 'Blight and bad nets: supplies may be short for {c}', yes: '{c} warns of short supply', no: 'Supplies fine at {c}' },
    { dir: 1, size: 0.08, sectors: ['food', 'retail'], text: '{c} is said to be raising its dividend', yes: '{c} raises the dividend', no: '{c} keeps the dividend flat' },
    { dir: 1, size: 0.09, sectors: ['energy', 'industry'], text: 'The city may order new works from {c}', yes: 'City orders new works from {c}', no: 'Budget cut shelves {c} order' },
    { dir: -1, size: 0.1, sectors: ['finance'], text: 'A big borrower of {c} is in trouble', yes: '{c} books a heavy loan loss', no: '{c} borrower pays up' },
    { dir: -1, size: 0.12, sectors: ['tech', 'retail'], text: 'A rival is about to undercut {c}', yes: 'Price war hits {c}', no: 'Rival folds, {c} unbothered' }
  ];

  // Surprises arrive during the week with no warning.
  const SHOCKS = [
    { size: -0.14, text: 'Fire at a {c} warehouse' },
    { size: -0.12, text: '{c} hit by a lawsuit nobody saw coming' },
    { size: 0.13, text: '{c} unveils an invention out of nowhere' },
    { size: 0.1, text: 'A famous singer cannot stop praising {c}' },
    { size: -0.09, text: '{c} chief says something unwise at dinner' },
    { size: 0.08, text: '{c} finds a cheaper way to do everything' },
    { size: -0.1, sectors: ['transport', 'energy', 'food'], text: 'Gale batters {c}' },
    { size: 0.09, sectors: ['industry', 'finance'], text: 'Building boom lifts {c}' }
  ];

  const SECTOR_NEWS = [
    { sector: 'tech', size: 0.06, text: 'Clever machines are the talk of the city' },
    { sector: 'tech', size: -0.07, text: 'Council floats a tax on software' },
    { sector: 'energy', size: 0.05, text: 'Cold snap sends power demand up' },
    { sector: 'energy', size: -0.05, text: 'Mild winter leaves fuel unsold' },
    { sector: 'transport', size: 0.05, text: 'Trade with the northern isles reopens' },
    { sector: 'transport', size: -0.06, text: 'Fog closes the harbor for days' },
    { sector: 'leisure', size: 0.06, text: 'Festival season packs the seafront' },
    { sector: 'leisure', size: -0.06, text: 'Households tighten belts, outings cancelled' },
    { sector: 'health', size: 0.05, text: 'Health vote passes with new funding' },
    { sector: 'retail', size: -0.05, text: 'Rain keeps shoppers home' },
    { sector: 'industry', size: 0.05, text: 'Mayor announces a new bridge' },
    { sector: 'food', size: 0.04, text: 'Record harvest makes ingredients cheap' }
  ];

  const UPGRADES = [
    { id: 'analyst', name: 'Research analyst', cost: 900, text: 'Shows the true odds behind every rumor.' },
    { id: 'terminal', name: 'Ledger terminal', cost: 1400, text: 'Marks each company as cheap, fair or dear, and hints at earnings.' },
    { id: 'desk2', name: 'Second desk', cost: 700, text: 'Room for a third client.' },
    { id: 'desk3', name: 'Back room', cost: 2200, text: 'Room for a fourth client.', needs: 'desk2' },
    { id: 'desk4', name: 'Upper floor', cost: 6000, text: 'Room for a fifth client.', needs: 'desk3' },
    { id: 'wire', name: 'Harbor newswire', cost: 1100, text: 'One extra rumor every week.' },
    { id: 'tea', name: 'Good tea service', cost: 800, text: 'Clients forgive a little more. Trust rises faster.' },
    { id: 'clerk', name: 'Compliance clerk', cost: 600, text: 'Refuses trades that break a client’s rules.' },
    { id: 'broker', name: 'Floor broker', cost: 1600, text: 'Halves the cost of every trade.' },
    { id: 'storm', name: 'Weather glass', cost: 2600, text: 'Warns you when the market is turning rough.' }
  ];

  const RANKS = [
    { rep: 0, name: 'Corner desk', tier: 0 },
    { rep: 25, name: 'Junior broker', tier: 1 },
    { rep: 70, name: 'Trusted broker', tier: 2 },
    { rep: 150, name: 'Harbor partner', tier: 3 },
    { rep: 300, name: 'Legend of Harbor Vale', tier: 3 }
  ];

  const ACHIEVEMENTS = [
    { id: 'first', name: 'First signature', text: 'Sign your first client.' },
    { id: 'goal', name: 'Promise kept', text: 'Finish a contract with the goal met.' },
    { id: 'three', name: 'Spotless', text: 'Earn a three-star review.' },
    { id: 'rumor', name: 'Good ears', text: 'Profit from a rumor that came true.' },
    { id: 'storm', name: 'Held the line', text: 'Get through a crash week losing under 3%.' },
    { id: 'aum', name: 'Six figures', text: 'Manage $250,000 at once.' },
    { id: 'million', name: 'The big ledger', text: 'Manage $1,000,000 at once.' },
    { id: 'full', name: 'Full house', text: 'Serve five clients at once.' },
    { id: 'clean', name: 'Clean hands', text: 'Meet the Saltmarsh Foundation’s goal.' },
    { id: 'year', name: 'A year on the desk', text: 'Stay in business for 52 weeks.' },
    { id: 'legend', name: 'Legend', text: 'Become the Legend of Harbor Vale.' }
  ];

  CD.data = { SECTORS, TAGS, COMPANIES, FUNDS, CLIENTS, RUMORS, SHOCKS, SECTOR_NEWS, UPGRADES, RANKS, ACHIEVEMENTS };
})(typeof window !== 'undefined' ? window : globalThis);
