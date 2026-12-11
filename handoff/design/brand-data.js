(function () {
  const MU = 'https://www.mruk.co.tz/', SW = 'https://www.skywood.co.tz/';
  // Official Skywood photos (client photo pack), optimised WebP served by the storefront.
  const SWL = '/img/products/skywood/';
  const MUL = '/img/products/mruk/';
  const BRANDS = {
    mruk: {
      key: 'mruk', name: 'Mr UK', legal: 'MR UK Corporation Ltd', domain: 'shop.mruk.co.tz', tagline: 'Home of the best quality',
      primary: '#1D2366', dark: '#12164A', soft: '#EEF0F8', ink: '#12164A', accent: '#A7A9AC', hi: '#0098DA', r: '22px', rs: '16px', head: '600', track: '-.032em',
      logoLight: 'data:image/png;base64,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', logoDark: MU + 'branding/logo-white.png', whatsapp: '255700000101', supportEmail: 'support@mruk.co.tz',
      heroImg: MU + 'Hero/hero-refrigerator.webp'
    },
    skywood: {
      key: 'skywood', name: 'Skywood', legal: 'Skywood Tanzania', domain: 'shop.skywood.co.tz', tagline: 'Beyond limits. Modern living redefined.',
      primary: '#1C1915', dark: '#14110E', soft: '#F6F2EB', ink: '#1C1915', accent: '#C9A96E', hi: '#C9A96E', r: '8px', rs: '6px', head: '440', track: '-.03em',
      logoLight: 'data:image/png;base64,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', logoDark: SW + 'branding/logo-black-trim.png', whatsapp: '255700000202', supportEmail: 'support@skywood.co.tz',
      heroImg: SWL + 'skywood-sky-50-5bi-2.webp'
    }
  };
  const CATS = {
    mruk: [
      { id: 'fridges', name: 'Refrigerators and Freezers', short: 'Refrigeration', img: MUL + 'mruk-uk-f275-58-5di0wd-1.webp', subs: ['Fridges', 'Freezers'] },
      { id: 'music-tv', name: 'Music and TV', short: 'Music and TV', img: MUL + 'mruk-uk-43p9-1.webp', subs: ['Televisions', 'Subwoofers'] },
      { id: 'kitchen', name: 'Kitchen Appliances', short: 'Kitchen', img: MUL + 'mruk-uk-6134-ge-1.webp', subs: ['Water dispensers', 'Standing cookers', 'Gas hobs', 'Blenders'] },
      { id: 'generators', name: 'Generators', short: 'Generators', img: MUL + 'mruk-uk-g3500q-1.webp', subs: ['Generators', 'Engines'] },
      { id: 'agriculture', name: 'Agriculture', short: 'Agriculture', img: MUL + 'mruk-surface-pump-1.webp', subs: ['Water pumps', 'Sprayer pumps', 'Pump controls', 'Hose pipes'] },
      { id: 'washing', name: 'Washing Machine', short: 'Laundry', img: MUL + 'mruk-uk-wm-8kg-1.webp', subs: ['Washing machines'] },
      { id: 'ac', name: 'Air Conditioning', short: 'Air Conditioning', img: MUL + 'mruk-ac-9000-btu-1.webp', subs: ['Split units'] }
    ],
    skywood: [
      { id: 'music', name: 'Music Systems', short: 'Music', img: SWL + 'skywood-b-09-1.webp', subs: ['Subwoofers', 'Soundbars', 'Rechargeable speakers', 'Party speakers', 'Boombox'] },
      { id: 'fridges', name: 'Refrigerators and Freezers', short: 'Refrigeration', img: SWL + 'skywood-sky-24-6bi-1.webp', subs: ['Top mount', 'Single door', 'Multi-door', 'French style', 'Combi', 'Side by side', 'Chest freezers'] },
      { id: 'kitchen', name: 'Kitchen Appliances', short: 'Kitchen', img: SWL + 'skywood-sk6031ges-1.webp', subs: ['Standing cookers', 'Built-in ovens', 'Microwaves', 'Range hoods', 'Built-in hobs', 'Blenders', 'Electric kettles', 'Water dispensers'] },
      { id: 'fans', name: 'Tower Fans', short: 'Tower Fans', img: SWL + 'skywood-tf4201trl-1.webp', subs: ['Tower fans', 'Cooling tower fans', 'Air purifier fans', 'Air coolers'] },
      { id: 'ac', name: 'Air Conditioning', short: 'Air Conditioning', img: SWL + 'skywood-csdc-12k-1.webp', subs: ['Inverter', 'On/off'] },
      { id: 'washing', name: 'Washing Machine', short: 'Laundry', img: SWL + 'skywood-xqb100-1729az-1.webp', subs: ['Top load', 'Front load'] }
    ]
  };
  const P = (brand, cat, sub, model, name, price, stock, features, img, tag) => ({ id: (brand + '-' + model).toLowerCase().replace(/[^a-z0-9]+/g, '-'), brand, cat, sub, model, name, price, stock, features, img: img || '', tag: tag || '' });
  const PRODUCTS = [
    P('mruk', 'fridges', 'Fridges', 'UK F275-58-5DI0WD', 'French Style Refrigerator', 2450000, 14, ['French style', 'Energy saving', 'Multi-door'], MU + 'Hero/hero-refrigerator.webp', 'Bestseller'),
    P('mruk', 'fridges', 'Fridges', 'UK F215-30-4DL-WD', 'Side by Side Refrigerator', 2150000, 6, ['Side by side', 'Water dispenser', 'Energy saving']),
    P('mruk', 'fridges', 'Fridges', 'UK F143-27-0WD', 'Double Door with Dispenser', 1190000, 11, ['Double door', '2L water dispenser', 'Energy saving']),
    P('mruk', 'fridges', 'Fridges', 'UK F120-20-2DIWD', 'Double Door Refrigerator', 980000, 9, ['Double door', '2L water dispenser']),
    P('mruk', 'fridges', 'Fridges', 'UK59', 'Double Door Refrigerator', 600000, 18, ['Double door', 'Energy saving']),
    P('mruk', 'fridges', 'Fridges', 'UK F47-094I', 'Single Door Refrigerator', 540000, 22, ['Single door', 'Energy saving']),
    P('mruk', 'fridges', 'Freezers', 'UK 50', '100L Chest Freezer', 480000, 3, ['100 litres', 'Energy efficient', 'Home and commercial'], MU + 'Hero/hero-freezer.webp'),
    P('mruk', 'fridges', 'Freezers', 'UK-145', 'Large Chest Freezer', 850000, 5, ['Large capacity', 'Commercial use']),
    P('mruk', 'music-tv', 'Televisions', 'UK 55 SMART', '55" Smart TV', 1350000, 7, ['Frameless', 'Slim design', 'AC and DC power'], MU + 'Hero/hero-tv.webp', 'New'),
    P('mruk', 'music-tv', 'Televisions', 'UK 43 SMART', '43" Smart TV', 820000, 12, ['Frameless', 'AC and DC power', 'CAM card support']),
    P('mruk', 'music-tv', 'Televisions', 'UK 43', '43" Frameless LED TV', 690000, 5, ['Frameless', 'AC and DC power', 'CAM card support']),
    P('mruk', 'music-tv', 'Televisions', 'UK 32 SMART', '32" Smart TV', 520000, 20, ['Frameless', 'AC and DC power', 'CAM card support']),
    P('mruk', 'music-tv', 'Subwoofers', 'UK X-15', 'X-15 Subwoofer', 380000, 10, ['Bass control', 'Treble control', 'Mid control']),
    P('mruk', 'music-tv', 'Subwoofers', 'UK T09', 'T09 Subwoofer', 220000, 16, ['AUX mode', 'Bluetooth', 'FM radio']),
    P('mruk', 'kitchen', 'Water dispensers', '2024R', 'Water Dispenser with Cabinet', 420000, 14, ['Top load', 'Cabinet compartment', 'Hot and cold tap']),
    P('mruk', 'kitchen', 'Water dispensers', '2024 M', 'Water Dispenser with Fridge', 520000, 8, ['Top load', 'Fridge compartment', 'Hot and cold tap']),
    P('mruk', 'kitchen', 'Standing cookers', 'UK-5055G3E1', 'Standing Cooker with Gas Oven', 460000, 9, ['Gas oven', 'Automatic ignition', 'Stainless steel top']),
    P('mruk', 'kitchen', 'Gas hobs', 'UK 6134 GE', 'Gas Hob with Timer', 280000, 13, ['Auto ignition', 'Timer']),
    P('mruk', 'kitchen', 'Gas hobs', 'G 7302', 'Gas Hob G 7302', 260000, 15, ['Auto ignition', 'Timer']),
    P('mruk', 'generators', 'Generators', 'UK G5500Q', 'G5500Q Generator', 1650000, 4, ['Key starter', '4 stroke', 'Up to 12 hours']),
    P('mruk', 'generators', 'Generators', 'UK G3500Q', 'G3500Q Generator', 1150000, 9, ['Key starter', '4 stroke', 'Up to 12 hours'], MU + 'Hero/hero-generator.webp', '12-hr runtime'),
    P('mruk', 'generators', 'Generators', 'UK 2500Q', '2500Q Generator', 560000, 11, ['Key starter', '4 stroke', 'Up to 12 hours']),
    P('mruk', 'generators', 'Generators', 'UK 1500', '1500 Generator', 560000, 17, ['Easy start', 'Minimal noise', 'High durability']),
    P('mruk', 'generators', 'Engines', 'mrUK ENGINE 170F', 'Engine 170F', 480000, 6, ['Modern carburettor', 'Fast ignition', 'Heavy power']),
    P('mruk', 'agriculture', 'Water pumps', 'Sewage Water Pump-5HP', '5HP Sewage Water Pump', 1240000, 2, ['5 HP', 'High flow', 'Farm and site'], MU + 'Hero/hero-water-pump.webp', 'Farm ready'),
    P('mruk', 'agriculture', 'Water pumps', 'Heavy Duty Water Pump-13HP', '13HP Heavy Duty Pump', 2300000, 3, ['13 HP', 'Heavy duty', 'High flow']),
    P('mruk', 'agriculture', 'Water pumps', 'Submissible Pump', 'Submersible Pump', 690000, 8, ['High lifting capacity', 'Energy efficient', 'Stainless steel body']),
    P('mruk', 'agriculture', 'Water pumps', 'Surface Pump', 'Surface Pump', 350000, 12, ['Strong pressure', 'Energy efficient', 'Rust resistant']),
    P('mruk', 'agriculture', 'Sprayer pumps', 'SPRAYER PUMP WX 6C', 'Sprayer Pump WX 6C', 280000, 20, ['High pressure', 'Chemical resistant', 'Heavy-duty body']),
    P('mruk', 'agriculture', 'Pump controls', 'Pump Control', 'Automatic Pump Control', 150000, 25, ['Auto start and stop', 'Dry-run protection', 'Voltage protection']),
    P('mruk', 'washing', 'Washing machines', 'UK 90WM', '9kg Washing Machine', 980000, 7, ['Water saving', 'Energy saving']),
    P('mruk', 'washing', 'Washing machines', 'UK 7OWM', '7kg Inverter Washing Machine', 760000, 10, ['Inverter', 'Water saving', 'Energy saving']),

    P('skywood', 'music', 'Party speakers', 'Q9', 'Q9 Party Speaker', 390000, 6, ['Dual 15" speakers', 'Mic input', 'Bluetooth, FM, USB']),
    P('skywood', 'music', 'Rechargeable speakers', 'Q10', 'Q10 Rechargeable Speaker', 320000, 9, ['15" speaker', 'Mic input', 'Bluetooth, FM, USB']),
    P('skywood', 'music', 'Soundbars', 'B 09', 'B 09 Soundbar', 300000, 11, ['600W power', 'Wireless', 'Bluetooth']),
    P('skywood', 'music', 'Soundbars', 'SB 12', 'SB 12 Soundbar', 280000, 14, ['350W power', 'Bluetooth', 'Black and silver']),
    P('skywood', 'music', 'Subwoofers', 'S 06', 'S 06 3.1 Speaker System', 320000, 18, ['3.1 speaker', 'AUX, USB, SD', 'FM radio'], '', 'Popular'),
    P('skywood', 'music', 'Boombox', 'BOOMBOX 3', 'Boombox 3', 320000, 15, ['Portable, rechargeable', '120W power', 'IPX6 water resistant']),
    P('skywood', 'fridges', 'French style', 'SKY-32-0BI', 'French Style Refrigerator', 1630000, 5, ['320L total no-frost', 'Electronic temperature control', 'External LED display', 'Super freeze and child lock']),
    P('skywood', 'fridges', 'Multi-door', 'SKY-50-5BI', 'Multi-Door Refrigerator', 2600000, 3, ['423L total no-frost', 'Kitchen fit, perfect slot-in', 'Triple inverter system', 'Fresh/frozen convertible zone']),
    P('skywood', 'fridges', 'Combi', 'SKY-24-6BI', 'Combi Refrigerator with Dispenser', 1200000, 10, ['247L total no-frost', 'Water dispenser', 'Electronic temperature control', 'Reversible door'], ''),
    P('skywood', 'fridges', 'Single door', 'SKY-17-3BG', 'Single Door Refrigerator', 690000, 16, ['151L (131L fridge, 20L chiller)', 'Semi-automatic defrost', 'Tempered glass shelves', 'Large crisper drawer']),
    P('skywood', 'fridges', 'Top mount', 'SKY-13-8', 'Top Mount Refrigerator', 660000, 12, ['138L (93L fridge, 45L freezer)', 'Mechanical temperature control', 'Crystal crisper drawer', 'Reversible door']),
    P('skywood', 'fridges', 'Chest freezers', 'SKY-25-0CF', 'Chest Freezer 250', 810000, 8, ['246L net capacity', 'Electronic control, LED display', 'Front water drain', 'Super freezing function']),
    P('skywood', 'kitchen', 'Standing cookers', 'SK6031GES', 'Standing Cooker with Oven', 820000, 21, ['Black tabletop', '2 gas + 2 electric', 'Built-in oven'], ''),
    P('skywood', 'kitchen', 'Built-in ovens', 'SKY-EM19A01', 'Built-in Oven with Air Fry', 910000, 6, ['70L capacity', '9 functions, digital control', 'Rotisserie and convection fan', 'Double glass door'], '', 'New'),
    P('skywood', 'kitchen', 'Microwaves', 'SKM-E9A', '30L Grill Microwave', 310000, 18, ['30L digital with grill', '950W microwave output', '5 power levels, 60 min timer', 'Black housing'], ''),
    P('skywood', 'kitchen', 'Range hoods', 'R10', 'R10 Range Hood', 350000, 9, ['60cm wide', 'Flat top', 'Touch panel']),
    P('skywood', 'kitchen', 'Built-in hobs', 'SK-G05', 'Built-in Gas Hob', 380000, 10, ['90cm 8mm tempered glass top', 'Copper and alu burners', 'Cast-iron pan supports', 'AC ignition, safety device']),
    P('skywood', 'kitchen', 'Blenders', 'MULTI-PURPOSE BLENDER P5A', 'Multi-Purpose Blender P5A', 170000, 4, ['2000W motor', 'Heavy duty', 'Food processor'], ''),
    P('skywood', 'kitchen', 'Electric kettles', 'Sk-20S03', '2.2L Electric Kettle', 60000, 40, ['2.2L capacity', 'Auto shut off', 'Dark stainless steel']),
    P('skywood', 'kitchen', 'Water dispensers', 'LC38 BLACK', 'LC38 Water Dispenser', 390000, 12, ['Hot 420W, 0.8L hot tank', 'Compressor cooling 100W', 'Tabletop loading', 'Hot, cold and room water']),
    P('skywood', 'fans', 'Tower fans', 'TF4201TRL', '42" Tower Fan', 210000, 6, ['42 inch', 'Variable speed and wind', '12 hour timer'], ''),
    P('skywood', 'fans', 'Cooling tower fans', 'CTF4203 Black', 'Cooling Tower Fan', 290000, 9, ['42 inch', '3.5L ice box tank', 'Variable speed']),
    P('skywood', 'fans', 'Air purifier fans', 'AF4204', 'Bladeless Air Purifier Fan', 410000, 5, ['48W DC motor', 'PM2.5 sensor', 'Air quality indicator'], '', 'New'),
    P('skywood', 'fans', 'Air coolers', 'AC2401', 'Air Cooler 6L', 200000, 7, ['24 inch fan', '6L ice box tank', 'Variable speed']),
    P('skywood', 'ac', 'Inverter', 'CSDC-12K', '12,000 BTU Inverter AC', 1150000, 8, ['Inverter', 'R410a', '3m copper pipes'], '', 'Energy saver'),
    P('skywood', 'ac', 'Inverter', 'CSDC-18K', '18,000 BTU Inverter AC', 1550000, 5, ['Inverter', 'R410a', '3m copper pipes']),
    P('skywood', 'ac', 'On/off', 'CSC-09K', '9,000 BTU Air Conditioner', 780000, 12, ['On/off model', 'R410a', '3m copper pipes']),
    P('skywood', 'ac', 'On/off', 'CSC-12K', '12,000 BTU Air Conditioner', 890000, 10, ['On/off model', 'R410a', '3m copper pipes']),
    P('skywood', 'washing', 'Top load', 'XQB100-1729AZ', '12kg Top Load Washing Machine', 690000, 9, ['12kg top load', 'Universal motor', '220–240V'], '')
  ];
  // Skywood draft products from the client's photo and spec pack (2026-11). They are hidden, with no price and no
  // stock, until staff set a price in Admin › Products › Drafts and publish them. Features, description and specs
  // come only from the spec documents; models that only have photos have none. See docs/skywood-photo-mapping.md.
  const D = (cat, sub, model, name, features, description, specs) => Object.assign(P('skywood', cat, sub, model, name, 0, 0, features || []), { hidden: true, draft: true, description: description || '', specs: (specs || []).map(([label, value]) => ({ label, value })) });
  const FRIDGE = (total, fridge, freezer, energy, size) => [['Total net capacity', total], ['Net fridge capacity', fridge]].concat(freezer ? [freezer] : []).concat([['Energy class', energy], ['Dimensions (W × D × H)', size]]);
  const CF = (l, energy, size) => [['Net freezer capacity', l], ['Energy class', energy], ['Dimensions (W × D × H)', size], ['Control', 'Electronic temperature control with LED display'], ['Functions', 'Super freezing, compressor switch-off'], ['Drain', 'Front water disposal device']];
  const OVEN = (functions, control, basket) => [['Capacity', '70 L'], ['Functions', functions], ['Control', control], ['Heating', 'Upper and lower electric elements, thermostat'], ['Extras', 'Rotisserie, convection fan, 1 × 25 W lamp'], ['Accessories', 'One grid, one tray' + (basket ? ', basket' : '')], ['Door', 'Double glass, removable inner glass'], ['Panel', 'Black tempered glass'], ['Handle', 'Aluminium'], ['Product size', '595 × 547 × 595 mm']];
  const HOB = (plate) => [['Cooktop', '8 mm tempered glass, bevel edge'], ['Bottom material', '0.7 mm']].concat(plate ? [plate] : []).concat([['Pan supports', 'Heavy cast iron'], ['Ignition', 'AC ignition'], ['Knobs', 'Metal'], ['Safety device', 'Yes'], ['Size', '600 × 520 mm']]);
  const WATER = (rows) => [['Power supply', '220 V, 50/60 Hz'], ['Heating', '420 W']].concat(rows);
  // Range hoods UK-R01 to UK-R09: spec sheet "GAS HOBS UK & SKY.pdf" (Skywood Drive pack); photos carry the Skywood logo.
  const HOOD_T = (type, width, glass) => [['Type', type], ['Width', width], ['Colour', 'Black'], ['Logo', 'With light'], ['Front glass height', glass], ['Switch', '3-speed hand sensor switch'], ['Lights', '2 × 1.5 W short LED'], ['Motor', 'AC'], ['Suction power', '1180 m³/h'], ['Noise level', '< 68 dB'], ['Corners', 'Round'], ['Included', '1 × 400 mm chimney, 1 × 1.5 m aluminium pipe']];
  const HOOD_T_FEATURES = (type, width) => [type + ', ' + width, '3-speed hand sensor switch', 'Suction power 1180 m³/h', 'Noise level below 68 dB'];
  const HOOD_T_TEXT = (type, width, glass) => type + ' range hood, ' + width + ', in black with a lit logo and a ' + glass + ' front glass. 3-speed hand sensor switch, AC motor, suction power 1180 m³/h, noise level below 68 dB, two 1.5 W LED lights. Supplied with a 400 mm chimney and a 1.5 m aluminium pipe.';
  const HOOD_G = (size, parts, lights) => [['Product dimensions', size], ['Front panel', 'Black glass'], ['Parts', parts], ['Motors', '2'], ['Lights', lights], ['Outlet vent', 'φ160 mm'], ['Filters', '3 baffle filters'], ['Wind wheel', 'Iron'], ['Oil collector', 'Plastic'], ['Included', '1.5 m aluminium pipe, 1.5 m power cord'], ['Plug', 'BS plug']];
  const HOOD_G_FEATURES = (size) => [size + ', black glass front panel', 'Two motors', '3 baffle filters', 'φ160 mm outlet vent'];
  const HOOD_G_TEXT = (size, parts, lights) => 'Range hood, ' + size + ', with a black glass front panel, ' + parts + ', two motors, ' + lights + ', a φ160 mm outlet vent, 3 baffle filters, an iron wind wheel and a plastic oil collector. Supplied with a 1.5 m aluminium pipe and a 1.5 m power cord with a BS plug.';
  const DRAFTS = [
    D('fridges', 'Combi', 'SKY-10-8', 'Combi Refrigerator 108L', ['108L (72L fridge, 36L freezer)', 'Mechanical temperature control', 'Tempered glass shelves', 'Reversible door'],
      'Combi refrigerator with a 72 L fridge and a 36 L freezer. Mechanical temperature control, tempered glass shelves, crystal crisper and freezer drawers, reversible door. Inox (SKY-10-8I) and silver (SKY-10-8S).',
      FRIDGE('108 L', '72 L', ['Net freezer capacity', '36 L'], 'F, E', '48 × 49 × 113 cm').concat([['Control', 'Mechanical'], ['Interior light', 'LED (optional)'], ['Colours', 'Inox (SKY-10-8I), silver (SKY-10-8S)']])),
    D('fridges', 'Top mount', 'SKY-12-5', 'Top Mount Refrigerator 125L', ['125L (92L fridge, 33L freezer)', 'Mechanical temperature control', 'Crystal crisper drawer', 'Reversible door'],
      'Top mount refrigerator with a 92 L fridge and a 33 L freezer. Mechanical temperature control, crystal crisper drawer and door balconies, reversible door. Inox (SKY-12-5I), silver (SKY-12-5S) and white (SKY-12-5W).',
      FRIDGE('125 L', '92 L', ['Net freezer capacity', '33 L'], 'F', '48 × 51 × 112 cm').concat([['Control', 'Mechanical'], ['Shelves', 'Glass and wire (optional)'], ['Colours', 'Inox (SKY-12-5I), silver (SKY-12-5S), white (SKY-12-5W)']])),
    D('fridges', 'Combi', 'SKY-14-2', 'Combi Refrigerator'),
    D('fridges', 'Single door', 'SKY-177-BIWD', 'Single Door Refrigerator with Water Dispenser', ['170L (150L fridge, 20L chiller)', 'Water dispenser', 'Semi-automatic defrost', 'Tempered glass shelves'],
      'Single door refrigerator with a 150 L fridge, a 20 L chiller and a water dispenser. Semi-automatic defrost, tempered glass shelves and a large crisper drawer.',
      [['Total net capacity', '170 L'], ['Net fridge capacity', '150 L'], ['Net chiller capacity', '20 L'], ['Dimensions (W × D × H)', '50 × 50 × 127 cm'], ['Water dispenser', 'Yes'], ['Defrost', 'Semi-automatic'], ['Handle', 'Recessed or external (optional)']]),
    D('fridges', 'Combi', 'SKY-24-6WD', 'Combi Refrigerator with Water Dispenser', ['248L (138L fridge, 110L freezer)', 'Water dispenser', 'Electronic temperature control', 'Reversible door'],
      'Combi refrigerator (defrost) with a 138 L fridge, a 110 L freezer and a water dispenser. Electronic temperature control, interior LED light, tempered glass shelves, crystal crisper and freezer drawers, reversible door.',
      FRIDGE('248 L', '138 L', ['Net freezer capacity', '110 L'], 'F, E', '55 × 57 × 172 cm').concat([['Water dispenser', 'Yes'], ['Control', 'Electronic'], ['Colour', 'Black inox']])),
    D('fridges', 'Side by side', 'SKY-43-9WD', 'Side by Side Refrigerator', ['439L total no-frost', 'Soft touch digital display', 'Super freeze and holiday functions', 'Child lock, door open alarm'],
      'Total no-frost side by side refrigerator: 288 L fridge and 148 + 3 L freezer. External soft touch digital display, interior LED lights, super freeze, holiday and child lock functions, door open alarm and DC centrifugal fan.',
      FRIDGE('439 L', '288 L', ['Net freezer capacity', '148 + 3 L'], 'F, E, D', '91 × 59 (without handle) × 177 cm').concat([['Cooling', 'Total no-frost'], ['Display', 'External soft touch digital'], ['Colour', 'Black inox']])),
    D('fridges', 'Chest freezers', 'SKY-10-0CF', 'Chest Freezer 98L', ['98L net capacity', 'Electronic control, LED display', 'Front water drain', 'Super freezing function'],
      'Chest freezer with 98 L net capacity, electronic temperature control with LED display, front water drain, super freezing and compressor switch-off functions.',
      CF('98 L', 'F, E', '55 × 48 × 85 cm')),
    D('fridges', 'Chest freezers', 'SKY-15-0CF', 'Chest Freezer 142L', ['142L net capacity', 'Electronic control, LED display', 'Front water drain', 'Super freezing function'],
      'Chest freezer with 142 L net capacity, electronic temperature control with LED display, front water drain, super freezing and compressor switch-off functions.',
      CF('142 L', 'F, E, D', '71 × 55 × 85 cm')),
    D('fridges', 'Chest freezers', 'SKY-20-0CF', 'Chest Freezer 198L', ['198L net capacity', 'Electronic control, LED display', 'Front water drain', 'Super freezing function'],
      'Chest freezer with 198 L net capacity, electronic temperature control with LED display, front water drain, super freezing and compressor switch-off functions.',
      CF('198 L', 'F, E', '91 × 55 × 85 cm')),
    D('kitchen', 'Built-in ovens', 'ED25A01', '70L Built-in Oven, 10 Functions', ['70L capacity', '10 functions, digital control', 'Rotisserie and convection fan', 'Double glass door'],
      '70 L built-in electric oven with 10 functions and digital control. Upper and lower elements with thermostat, rotisserie, convection fan and lamp, one grid and one tray, black tempered glass panel and double glass door.',
      OVEN('10', 'Digital')),
    D('kitchen', 'Built-in ovens', 'EM04A05', '70L Built-in Oven with Basket, 10 Functions', ['70L capacity', '10 functions, digital control', 'Rotisserie and convection fan', 'Double glass door'],
      '70 L built-in electric oven with 10 functions and digital control. Upper and lower elements with thermostat, rotisserie, convection fan and lamp, one grid, one tray and a basket, black tempered glass panel and double glass door.',
      OVEN('10', 'Digital', true)),
    D('kitchen', 'Built-in ovens', 'EM10A02', '70L Built-in Oven, Mechanical Control', ['70L capacity', '9 functions, 120 min timer', 'Rotisserie and convection fan', 'Double glass door'],
      '70 L built-in electric oven with 9 functions, mechanical control and a 120-minute timer. Black tempered glass panel with mirror design, rotisserie, convection fan and lamp, one grid, one tray and a basket.',
      OVEN('9', 'Mechanical, 120 min timer', true)),
    D('kitchen', 'Built-in ovens', 'EM10A04', '70L Built-in Oven, Digital Timer', ['70L capacity', '9 functions, 2 knobs and digital timer', 'Rotisserie and convection fan', 'Double glass door'],
      '70 L built-in electric oven with 9 functions, 2 knobs and a digital timer. Upper and lower elements with thermostat, rotisserie, convection fan and lamp, one grid, one tray and a basket, double glass door.',
      OVEN('9', '2 knobs and digital timer', true)),
    D('kitchen', 'Standing cookers', 'SK5031GEB', 'Standing Cooker with Oven'),
    D('kitchen', 'Standing cookers', 'SK5031GES', 'Standing Cooker with Oven'),
    D('kitchen', 'Standing cookers', 'SK6031GEB', 'Standing Cooker with Oven'),
    D('kitchen', 'Microwaves', 'SKM20-E70', '20L Microwave', ['20L mechanical control', '700W microwave output', '5 power levels, 35 min timer', 'White housing and cavity'],
      '20 L microwave with mechanical control: 700 W output, 5 power levels, a 35-minute timer and a 245 mm glass turntable. White housing and white cavity.',
      [['Capacity', '20 L'], ['Control', 'Mechanical'], ['Microwave output', '700 W'], ['Microwave input', '1100 W'], ['Power levels', '5'], ['Timer', '35 min'], ['Turntable', '245 mm glass'], ['Power supply', '230 V, 50 Hz'], ['Plug', 'BS'], ['Colour', 'White housing, white cavity']]),
    D('kitchen', 'Microwaves', 'SKM23-E80', '23L Grill Microwave', ['23L digital with grill', '800W microwave output', '10 power levels, 99 min 99 s timer', 'Grey housing and cavity'],
      '23 L digital microwave with grill: 800 W output, 10 power levels, a 99 min 99 s timer and a 285 mm glass turntable. Grey housing and grey cavity.',
      [['Capacity', '23 L'], ['Control', 'Digital'], ['Grill', 'Yes'], ['Microwave output', '800 W'], ['Microwave input', '1280 W'], ['Power levels', '10'], ['Timer', '99 min 99 s'], ['Turntable', '285 mm glass'], ['Power supply', '230 V, 50 Hz'], ['Plug', 'BS'], ['Colour', 'Grey housing, grey cavity']]),
    D('kitchen', 'Microwaves', 'BIMWO-SKQ25N-E8I', '25L Built-in Grill Microwave', ['25L built-in, digital', '850W microwave output, grill', '5 power levels, 60 min timer', '285mm glass turntable'],
      '25 L digital built-in microwave with grill: 850 W output, 5 power levels, a 60-minute timer and a 285 mm glass turntable.',
      [['Capacity', '25 L'], ['Type', 'Built-in'], ['Control', 'Digital'], ['Grill', 'Yes'], ['Microwave output', '850 W'], ['Microwave input', '1320 W'], ['Power levels', '5'], ['Timer', '60 min'], ['Turntable', '285 mm glass'], ['Power supply', '230 V, 50 Hz'], ['Plug', 'BS']]),
    D('kitchen', 'Microwaves', 'BIMWO-SKI25N', '25L Built-in Grill Microwave, Stainless Cavity', ['25L built-in, digital', '900W microwave output, grill', '5 power levels, 60 min timer', 'Stainless steel cavity'],
      '25 L digital built-in microwave with grill: 900 W output, 5 power levels, a 60-minute timer and a 285 mm glass turntable. Black housing and stainless steel cavity.',
      [['Capacity', '25 L'], ['Type', 'Built-in'], ['Control', 'Digital'], ['Grill', 'Yes'], ['Microwave output', '900 W'], ['Power levels', '5'], ['Timer', '60 min'], ['Turntable', '285 mm glass'], ['Power supply', '230 V, 50 Hz'], ['Plug', 'BS'], ['Colour', 'Black housing, stainless steel cavity']]),
    D('kitchen', 'Built-in hobs', 'SK-G01', 'Built-in Gas Hob with Hot Plate', ['60cm 8mm tempered glass top', '1200W hot plate', 'Cast-iron pan supports', 'AC ignition, safety device'],
      'Built-in gas hob with an 8 mm tempered glass top (bevel edge), a 1200 W hot plate, heavy cast-iron pan supports, metal knobs, AC ignition and a safety device. 600 × 520 mm.',
      HOB(['Hot plate', '1200 W'])),
    D('kitchen', 'Built-in hobs', 'SK-G02', 'Built-in Gas Hob with Ceramic Burner', ['60cm 8mm tempered glass top', 'Copper and alu burners, 1200W ceramic burner', 'Cast-iron pan supports', 'AC ignition, safety device'],
      'Built-in gas hob with an 8 mm tempered glass top (bevel edge), copper and aluminium burners, a 1200 W ceramic burner, heavy cast-iron pan supports, metal knobs, AC ignition and a safety device. 600 × 520 mm.',
      HOB(['Burners', 'Copper + aluminium; 1200 W ceramic burner'])),
    D('kitchen', 'Built-in hobs', 'SK-G03', 'Built-in Gas Hob', ['60cm 8mm tempered glass top', 'Copper and alu burners', 'Cast-iron pan supports', 'AC ignition, safety device'],
      'Built-in gas hob with an 8 mm tempered glass top (bevel edge), copper and aluminium burners, heavy cast-iron pan supports, metal knobs, AC ignition and a safety device. 600 × 520 mm.',
      HOB(['Burners', 'Copper + aluminium'])),
    D('kitchen', 'Built-in hobs', 'SK-G04', 'Built-in Gas Hob', ['8mm tempered glass top', 'Copper and alu burners', 'Cast-iron pan supports', 'AC ignition, safety device'],
      'Built-in gas hob with an 8 mm tempered glass top (bevel edge), copper and aluminium burners, heavy cast-iron pan supports, metal knobs, AC ignition and a safety device.',
      HOB(['Burners', 'Copper + aluminium'])),
    D('kitchen', 'Range hoods', 'R-02', 'Range Hood'),
    D('kitchen', 'Range hoods', 'R-02S', 'Range Hood'),
    D('kitchen', 'Range hoods', 'UK-R01', 'T-shape Range Hood 800mm', HOOD_T_FEATURES('T-shape', '800 mm'), HOOD_T_TEXT('T-shape', '800 mm', '5 cm'), HOOD_T('T-shape', '800 mm', '5 cm')),
    D('kitchen', 'Range hoods', 'UK-R02', 'T-shape Range Hood 800mm', HOOD_T_FEATURES('T-shape', '800 mm'), HOOD_T_TEXT('T-shape', '800 mm', '5 cm'), HOOD_T('T-shape', '800 mm', '5 cm')),
    D('kitchen', 'Range hoods', 'UK-R03', 'T-shape Range Hood 600mm', HOOD_T_FEATURES('T-shape', '600 mm'), HOOD_T_TEXT('T-shape', '600 mm', '4 cm'), HOOD_T('T-shape', '600 mm', '4 cm')),
    D('kitchen', 'Range hoods', 'UK-R04', 'T-shape Range Hood 600mm', HOOD_T_FEATURES('T-shape', '600 mm'), HOOD_T_TEXT('T-shape', '600 mm', '5 cm'), HOOD_T('T-shape', '600 mm', '5 cm')),
    D('kitchen', 'Range hoods', 'UK-R05', 'Auto Range Hood 600mm', HOOD_T_FEATURES('Auto', '600 mm'), HOOD_T_TEXT('Auto', '600 mm', '5 cm'), HOOD_T('Auto', '600 mm', '5 cm')),
    D('kitchen', 'Range hoods', 'UK-R07 600MM', 'Range Hood 600mm', HOOD_G_FEATURES('600 × 460 mm'), HOOD_G_TEXT('600 × 460 mm', '2 pcs black painted filter', '2 LED lights'), HOOD_G('600 × 460 mm', '2 pcs black painted filter', '2 LED lights')),
    D('kitchen', 'Range hoods', 'UK-R07 800MM', 'Range Hood 800mm', HOOD_G_FEATURES('800 × 460 mm'), HOOD_G_TEXT('800 × 460 mm', '3 pcs black painted filter', '2 LED lights'), HOOD_G('800 × 460 mm', '3 pcs black painted filter', '2 LED lights')),
    D('kitchen', 'Range hoods', 'UK-R08 600MM', 'Range Hood 600mm, Matt', HOOD_G_FEATURES('600 × 460 mm, matt'), HOOD_G_TEXT('600 × 460 mm, matt', '2 pcs black painted chimney', '2 LED lights'), HOOD_G('600 × 460 mm, matt', '2 pcs black painted chimney', '2 LED lights')),
    D('kitchen', 'Range hoods', 'UK-R08 800MM', 'Range Hood 800mm, Matt', HOOD_G_FEATURES('800 × 460 mm, matt'), HOOD_G_TEXT('800 × 460 mm, matt', '2 pcs black painted chimney', '2 LED lights'), HOOD_G('800 × 460 mm, matt', '2 pcs black painted chimney', '2 LED lights')),
    D('kitchen', 'Range hoods', 'UK-R09', 'Range Hood 600mm, Long LED Light', HOOD_G_FEATURES('600 × 460 mm, black'), HOOD_G_TEXT('600 × 460 mm, black', '2 pcs aluminium filter', 'a long LED light'), HOOD_G('600 × 460 mm, black', '2 pcs aluminium filter', 'a long LED light')),
    D('kitchen', 'Blenders', 'NK-B148', '2-in-1 Table Blender', ['500W copper motor', '2 speeds with pulse', '1.25L glass jar', 'Grinder jar'],
      '2-in-1 table blender with a 500 W copper motor, 2 speeds with pulse, a 1.25 L glass jar and a grinder. Plastic body with stainless steel decoration.',
      [['Power', '500 W'], ['Motor', 'Copper'], ['Speeds', '2 + pulse'], ['Jars', '1.25 L glass jar, PC grinder'], ['Body', 'Plastic with stainless steel decoration'], ['Power supply', '220–240 V, 50 Hz'], ['Plug', 'BS, 1 m cord']]),
    D('kitchen', 'Blenders', 'NK-B141', '3-in-1 Table Blender', ['700W copper motor', '2 speeds with pulse', '2L jar, grinder and chopper', 'Matte black body'],
      '3-in-1 table blender with a 700 W copper motor, 2 speeds with pulse, a 2 L PC jar, a grinder jar and a chopper bowl. Matte black plastic body.',
      [['Power', '700 W'], ['Motor', 'Copper'], ['Speeds', '2 + pulse'], ['Jars', '2 L PC jar, PC grinder jar, PC chopper bowl'], ['Body', 'Plastic, matte black'], ['Power supply', '220–240 V, 50/60 Hz'], ['Plug', 'BS, 1 m cord']]),
    D('kitchen', 'Blenders', 'NK-J268', '4-in-1 Juice Extractor', ['700W copper motor', '800ml juice jar, 65mm feed', 'Glass jar, grinder and chopper', 'Stainless steel body'],
      '4-in-1 juice extractor with a 700 W copper motor, 2 speeds with pulse, an 800 ml juice jar, a 1500 ml pulp container and a 65 mm feed chute. Comes with a 1 L glass jar, a glass grinder jar and a glass chopper. Stainless steel body and handle.',
      [['Power', '700 W'], ['Motor', 'Copper'], ['Speeds', '2 + pulse'], ['Juice jar', '800 ml'], ['Pulp container', '1500 ml'], ['Feed chute', 'Φ65 mm'], ['Attachments', '1 L glass jar, glass grinder jar, glass chopper'], ['Body', 'Stainless steel'], ['Power supply', '220–240 V, 50/60 Hz'], ['Plug', 'BS, 1 m cord']]),
    D('kitchen', 'Blenders', 'NK-J220B', '5-in-1 Juice Extractor', ['1200W copper motor', '1L juice jar, 83mm feed', 'Glass jar, grinder and food processor', 'Stainless steel body'],
      '5-in-1 juice extractor with a 1200 W copper motor, 2 speeds with pulse, a 1 L juice jar, a 2.5 L pulp container and an 83 mm feed chute. Comes with a 1.5 L glass jar, a glass grinder jar and a processor bowl with shred and slice blades. Stainless steel body and handle.',
      [['Power', '1200 W'], ['Motor', 'Copper'], ['Speeds', '2 + pulse'], ['Juice jar', '1 L'], ['Pulp container', '2.5 L'], ['Feed chute', 'Φ83 mm'], ['Attachments', '1.5 L glass jar, glass grinder jar, processor bowl with shred and slice blades'], ['Body', 'Stainless steel'], ['Power supply', '220–240 V, 50/60 Hz'], ['Plug', 'BS, 1 m cord']]),
    D('kitchen', 'Electric kettles', 'SK-8823', 'Electric Kettle'),
    D('kitchen', 'Electric kettles', 'SK-8870', 'Electric Kettle'),
    D('kitchen', 'Water dispensers', 'LC38 WHITE', 'LC38 Water Dispenser, White', ['Hot 420W, 0.8L hot tank', 'Compressor cooling 100W', 'Tabletop loading'],
      'Tabletop water dispenser: 420 W heating with a 0.8 L hot tank and 100 W compressor cooling.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Tabletop'], ['Hot tank', '0.8 L'], ['Colour', 'White']])),
    D('kitchen', 'Water dispensers', 'LC38 SILVER', 'LC38 Water Dispenser, Silver', ['Hot 420W, 0.8L hot tank', 'Compressor cooling 100W', 'Tabletop loading', 'Hot, cold and room water'],
      'Tabletop water dispenser: 420 W heating with a 0.8 L hot tank, 100 W compressor cooling, and hot, cold and room-temperature water with 3 push buttons.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Tabletop'], ['Hot tank', '0.8 L'], ['Water', 'Hot, cold and room, 3 push buttons'], ['Colour', 'Silver']])),
    D('kitchen', 'Water dispensers', 'LC38T', 'LC38T Water Dispenser with Storage Cabinet', ['Hot 420W, compressor cooling 100W', 'Top loading, storage cabinet', 'Hot, cold and room water', '304 stainless steel hot tank'],
      'Top loading water dispenser with a storage cabinet: 420 W heating, 100 W compressor cooling, hot, cold and room-temperature water with 3 piano push buttons and a 304 stainless steel hot water tank.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Top loading'], ['Storage', 'Storage cabinet'], ['Water', 'Hot, cold and room, 3 piano push buttons'], ['Hot water tank', '304 stainless steel']])),
    D('kitchen', 'Water dispensers', 'LC31T', 'LC31T Water Dispenser with Refrigerator', ['Hot 420W, compressor cooling 100W', 'Top loading, with refrigerator', 'Hot, cold and room water', '304 stainless steel hot tank'],
      'Top loading water dispenser with a refrigerator: 420 W heating, 100 W compressor cooling, hot, cold and room-temperature water with 3 piano push buttons and a 304 stainless steel hot water tank.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Top loading'], ['Storage', 'Refrigerator'], ['Water', 'Hot, cold and room, 3 piano push buttons'], ['Hot water tank', '304 stainless steel']])),
    D('kitchen', 'Water dispensers', 'LC32F', 'LC32F Bottom Loading Water Dispenser', ['Hot 420W, compressor cooling 100W', 'Bottom loading', 'Hot, cold and room water', '304 stainless steel hot tank'],
      'Bottom loading water dispenser: 420 W heating, 100 W compressor cooling, hot, cold and room-temperature water with 3 piano push buttons and a 304 stainless steel hot water tank.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Bottom loading'], ['Water', 'Hot, cold and room, 3 piano push buttons'], ['Hot water tank', '304 stainless steel']])),
    D('kitchen', 'Water dispensers', 'LC37F', 'LC37F Bottom Loading Water Dispenser', ['Hot 420W, compressor cooling 100W', 'Bottom loading', 'Hot, cold and room water', '304 stainless steel hot tank'],
      'Bottom loading water dispenser: 420 W heating, 100 W compressor cooling, hot, cold and room-temperature water with 3 piano push buttons and a 304 stainless steel hot water tank.',
      WATER([['Cooling', 'Compressor, 100 W'], ['Loading', 'Bottom loading'], ['Water', 'Hot, cold and room, 3 piano push buttons'], ['Hot water tank', '304 stainless steel']])),
    D('kitchen', 'Water dispensers', 'LCD31F', 'LCD31F Full Touch Water Dispenser', ['Full touch display', 'Bottom loading, 5-gallon bottles', 'Hot, cold and room water', '304 stainless steel water tank'],
      'Bottom loading water dispenser for 5-gallon bottles with a full touch display: 420 W heating, hot, cold and room-temperature water, ABS body (black with grey decoration) and a 304 stainless steel water tank.',
      WATER([['Display', 'Full touch'], ['Loading', 'Bottom loading, 5-gallon bottles'], ['Water', 'Hot, cold and room'], ['Body', 'ABS, black with grey decoration'], ['Water tank', '304 stainless steel']])),
    D('kitchen', 'Water dispensers', 'LCE089L', 'LCE089L Instant Heating Water Dispenser', ['Instant heating 420W', 'Bottom loading, storage cabinet', 'Hot and room water', 'No cooling'],
      'Bottom loading water dispenser with instant heating (420 W) and a storage cabinet. Hot and room-temperature water; no cooling.',
      WATER([['Cooling', 'None'], ['Heating type', 'Instant heating'], ['Loading', 'Bottom loading'], ['Storage', 'Storage cabinet'], ['Water', 'Hot and room']])),
    D('kitchen', 'Water dispensers', 'TEA BAR', 'Tea Bar'),
    D('music', 'Soundbars', 'SK2023-B01', 'Soundbar with Subwoofer'),
    D('music', 'Soundbars', 'SK2023-B02', 'Soundbar with Subwoofer'),
    D('music', 'Soundbars', 'SK2025-B03', 'Soundbar with Subwoofer'),
    D('music', 'Soundbars', 'SK2025-B05', 'Soundbar with Subwoofer'),
    D('music', 'Soundbars', 'SK2025-B07', 'Soundbar with Subwoofer'),
    D('music', 'Subwoofers', 'SK2023-S04', 'Tower Speaker System with Subwoofer'),
    D('music', 'Subwoofers', 'SK2023-S05', 'Tower Speaker System with Subwoofer'),
    D('music', 'Boombox', 'BOOMBOX 2', 'Boombox 2'),
    D('fans', 'Cooling tower fans', 'CTF4202TR-L', 'Cooling Tower Fan'),
    D('fans', 'Tower fans', 'TF1302', 'Tower Fan'),
    D('fans', 'Tower fans', 'TF2902TR-L', 'Tower Fan'),
    D('fans', 'Tower fans', 'TF4001TR-L', 'Tower Fan'),
    D('ac', 'On/off', 'CSC-18K', '18,000 BTU Air Conditioner'),
    D('ac', 'On/off', 'CSC-24K', '24,000 BTU Air Conditioner'),
    D('ac', 'Inverter', 'CSDC-09K', '9,000 BTU Inverter AC'),
    D('ac', 'Inverter', 'CSDC-24K', '24,000 BTU Inverter AC'),
    D('washing', 'Top load', 'XQB120-1729A', 'Top Load Washing Machine'),
    D('washing', 'Top load', 'XQB60-1729A', 'Top Load Washing Machine'),
    D('washing', 'Front load', 'XQG100-1458DPH', 'Front Load Washing Machine')
  ];
  PRODUCTS.push.apply(PRODUCTS, DRAFTS);
  // Mr UK drafts from the client photo pack (Google Drive, Nov 2026): hidden, no price, until staff confirm price and specs.
  const MD = (cat, sub, model, name, features) => Object.assign(P('mruk', cat, sub, model, name, 0, 0, features || []), { hidden: true, draft: true, description: '', specs: [] });
  const MRUK_DRAFTS = [
    MD('fridges', 'Fridges', 'UK-F42', 'Double Door Refrigerator (white, silver, black)', ['Double door', 'Three colours']),
    MD('fridges', 'Fridges', 'UK-F43', 'Double Door Refrigerator (stainless)', ['Double door', 'Stainless finish']),
    MD('fridges', 'Fridges', 'UK-F56', 'Double Door Refrigerator', ['Double door']),
    MD('fridges', 'Fridges', 'UK-F57', 'Double Door Refrigerator (gold)', ['Double door', 'Gold finish']),
    MD('fridges', 'Fridges', 'UK-F93', 'Double Door Refrigerator', ['Double door']),
    MD('fridges', 'Fridges', 'UK-F103 WD', 'Double Door Refrigerator with Dispenser', ['Double door', 'Water dispenser']),
    MD('fridges', 'Fridges', 'UK-F215', 'Side by Side Refrigerator (no dispenser)', ['Side by side']),
    MD('fridges', 'Fridges', 'UK Showcase Fridge', 'Showcase Display Fridge', ['Glass door', 'Commercial display']),
    MD('fridges', 'Fridges', 'DSC01525', 'Double Door Refrigerator (model to confirm)', []),
    MD('fridges', 'Freezers', 'Chest Freezer 75', 'Chest Freezer 75', ['Chest freezer']),
    MD('fridges', 'Freezers', 'Chest Freezer 100', 'Chest Freezer 100', ['Chest freezer']),
    MD('fridges', 'Freezers', 'Chest Freezer 125', 'Chest Freezer 125', ['Chest freezer']),
    MD('fridges', 'Freezers', 'Double-Lid Chest Freezer', 'Double-Lid Chest Freezer', ['Two lids', 'Large capacity']),
    MD('fridges', 'Freezers', 'Showcase Chest Freezer Big', 'Showcase Chest Freezer (large)', ['Glass sliding lids', 'Commercial display']),
    MD('fridges', 'Freezers', 'Showcase Chest Freezer Small', 'Showcase Chest Freezer (small)', ['Glass sliding lids', 'Commercial display']),
    MD('generators', 'Generators', 'UK-6500Q', '6500Q Generator', ['Enclosed frame', 'Wheels']),
    MD('music-tv', 'Subwoofers', 'UK-T05', 'T05 Subwoofer System', []),
    MD('music-tv', 'Subwoofers', 'UK-T08', 'T08 Subwoofer System', ['LED light']),
    MD('music-tv', 'Subwoofers', 'UK-T11', 'T11 Home Theatre System', ['Tower speakers']),
    MD('music-tv', 'Subwoofers', 'UK-T18', 'T18 Subwoofer System', []),
    MD('music-tv', 'Subwoofers', 'UK-T19', 'T19 Subwoofer System', ['Tower speakers']),
    MD('music-tv', 'Subwoofers', 'UK-T21', 'T21 Home Theatre System', ['Tower speakers']),
    MD('music-tv', 'Subwoofers', 'UK-T22', 'T22 Subwoofer System', ['RGB light', 'Remote control']),
    MD('music-tv', 'Subwoofers', 'UK-S16', 'S16 Subwoofer System', ['LED light']),
    MD('music-tv', 'Subwoofers', 'UK-S17', 'S17 Home Theatre System', ['LED light', 'Tower speakers']),
    MD('music-tv', 'Subwoofers', 'UK-SB234', 'SB 234 Speaker System', []),
    MD('music-tv', 'Subwoofers', 'UK-SB243', 'SB 243 Speaker System', []),
    MD('music-tv', 'Subwoofers', 'UK RGB System', 'RGB Home Audio Speaker System', ['RGB light', 'Speaker stands']),
    MD('music-tv', 'Televisions', 'UK 40', '40\' LED TV', []),
    MD('music-tv', 'Televisions', 'UK 43P9', '43\' LED TV (43P9)', []),
    MD('music-tv', 'Televisions', 'UK 55 New', '55\' LED TV (new model, to confirm)', []),
    MD('music-tv', 'Televisions', 'TV 525D8181', 'LED TV (model to confirm)', []),
    MD('music-tv', 'Televisions', 'TV 20210129', 'LED TV (model to confirm, side view)', []),
    MD('kitchen', 'Standing cookers', 'L500', 'L500 Standing Cooker', ['Black or silver']),
    MD('kitchen', 'Gas hobs', 'UK 9285', 'Gas Hob 9285', ['Five burners']),
    MD('kitchen', 'Gas hobs', 'UK GE1', 'Gas and Electric Hob GE1', ['Three gas burners, one hot plate']),
    MD('kitchen', 'Gas hobs', 'UK SE1', 'Stainless Gas and Electric Hob SE1', ['Stainless steel', 'Three gas burners, one hot plate']),
    MD('kitchen', 'Blenders', 'Blender Stainless', 'Blender with Grinder (stainless)', ['Glass jug', 'Grinder cup']),
    MD('kitchen', 'Blenders', 'Blender 3-in-1', '3-in-1 Blender (red)', ['Two grinder cups', 'Pulse and two speeds']),
    MD('ac', 'Split units', 'AC 9000 BTU', '9,000 BTU Split Air Conditioner', ['Indoor and outdoor unit']),
    MD('washing', 'Washing machines', 'UK-WM 6.5kg', '6.5kg Twin Tub Washing Machine', ['Twin tub']),
    MD('washing', 'Washing machines', 'UK-WM 8kg', '8kg Twin Tub Washing Machine', ['Twin tub']),
    MD('washing', 'Washing machines', 'UK-WM 10kg', '10kg Twin Tub Washing Machine', ['Twin tub']),
    MD('washing', 'Washing machines', 'UK-WM 14kg', '14kg Twin Tub Washing Machine', ['Twin tub']),
    MD('washing', 'Washing machines', 'UK-WM 16kg', '16kg Twin Tub Washing Machine', ['Twin tub']),
    MD('washing', 'Washing machines', 'Twin Tub 525D8129', 'Twin Tub Washing Machine (model to confirm)', ['Twin tub']),
    MD('agriculture', 'Water pumps', 'UK 0.37 F', 'Submersible Pump 0.37 kW with Float Switch', ['Float switch', 'Stainless body']),
    MD('agriculture', 'Water pumps', 'UK 1.1 F', 'Submersible Pump 1.1 kW with Float Switch', ['Float switch', 'Stainless body']),
    MD('agriculture', 'Water pumps', 'Submersible Pump Yellow', 'Submersible Dirty Water Pump (model to confirm)', []),
    MD('agriculture', 'Hose pipes', 'Hose Pipe', 'Layflat Hose Pipe', [])
  ];
  PRODUCTS.push.apply(PRODUCTS, MRUK_DRAFTS);
  // Mr UK product photos: id -> number of files (<id>-1.webp is the front shot), drafts included. See docs/mruk-photo-mapping.md.
  const MU_PHOTOS = {'mruk-uk-f275-58-5di0wd': 1, 'mruk-uk-f215-30-4dl-wd': 1, 'mruk-uk-f143-27-0wd': 1, 'mruk-uk-f120-20-2diwd': 1, 'mruk-uk-50': 1, 'mruk-uk-1500': 1, 'mruk-uk-2500q': 1, 'mruk-uk-g3500q': 1, 'mruk-uk-g5500q': 1, 'mruk-uk-t09': 3, 'mruk-uk-6134-ge': 1, 'mruk-pump-control': 2, 'mruk-surface-pump': 3, 'mruk-submissible-pump': 2, 'mruk-uk-f42': 1, 'mruk-uk-f43': 1, 'mruk-uk-f56': 1, 'mruk-uk-f57': 1, 'mruk-uk-f93': 1, 'mruk-uk-f103-wd': 1, 'mruk-uk-f215': 1, 'mruk-uk-showcase-fridge': 1, 'mruk-dsc01525': 1, 'mruk-chest-freezer-75': 1, 'mruk-chest-freezer-100': 1, 'mruk-chest-freezer-125': 1, 'mruk-double-lid-chest-freezer': 1, 'mruk-showcase-chest-freezer-big': 1, 'mruk-showcase-chest-freezer-small': 1, 'mruk-uk-6500q': 1, 'mruk-uk-t05': 1, 'mruk-uk-t08': 2, 'mruk-uk-t11': 2, 'mruk-uk-t18': 1, 'mruk-uk-t19': 1, 'mruk-uk-t21': 2, 'mruk-uk-t22': 3, 'mruk-uk-s16': 1, 'mruk-uk-s17': 1, 'mruk-uk-sb234': 1, 'mruk-uk-sb243': 1, 'mruk-uk-rgb-system': 2, 'mruk-uk-40': 1, 'mruk-uk-43p9': 1, 'mruk-uk-55-new': 2, 'mruk-tv-525d8181': 2, 'mruk-tv-20210129': 1, 'mruk-l500': 2, 'mruk-uk-9285': 1, 'mruk-uk-ge1': 1, 'mruk-uk-se1': 1, 'mruk-blender-stainless': 1, 'mruk-blender-3-in-1': 2, 'mruk-ac-9000-btu': 4, 'mruk-uk-wm-6-5kg': 1, 'mruk-uk-wm-8kg': 1, 'mruk-uk-wm-10kg': 1, 'mruk-uk-wm-14kg': 1, 'mruk-uk-wm-16kg': 1, 'mruk-twin-tub-525d8129': 2, 'mruk-uk-0-37-f': 2, 'mruk-uk-1-1-f': 2, 'mruk-submersible-pump-yellow': 4, 'mruk-hose-pipe': 2};
  // Skywood product photos: id -> number of files (<id>-1.webp is the front shot), drafts included. See docs/skywood-photo-mapping.md.
  const SW_PHOTOS = { 'skywood-sky-32-0bi': 2, 'skywood-sky-50-5bi': 2, 'skywood-sky-24-6bi': 2, 'skywood-sky-17-3bg': 1, 'skywood-sky-13-8': 4, 'skywood-sky-25-0cf': 2, 'skywood-sk6031ges': 1, 'skywood-sky-em19a01': 5, 'skywood-skm-e9a': 5, 'skywood-sk-g05': 2, 'skywood-multi-purpose-blender-p5a': 2, 'skywood-sk-20s03': 1, 'skywood-lc38-black': 1, 'skywood-tf4201trl': 2, 'skywood-ctf4203-black': 3, 'skywood-af4204': 1, 'skywood-ac2401': 3, 'skywood-csdc-12k': 2, 'skywood-csdc-18k': 2, 'skywood-csc-09k': 2, 'skywood-csc-12k': 2, 'skywood-xqb100-1729az': 1, 'skywood-b-09': 1, 'skywood-sky-10-8': 3, 'skywood-sky-12-5': 4, 'skywood-sky-14-2': 3, 'skywood-sky-177-biwd': 2, 'skywood-sky-24-6wd': 2, 'skywood-sky-43-9wd': 2, 'skywood-sky-10-0cf': 2, 'skywood-sky-15-0cf': 2, 'skywood-sky-20-0cf': 2, 'skywood-ed25a01': 5, 'skywood-em04a05': 5, 'skywood-em10a02': 5, 'skywood-em10a04': 5, 'skywood-sk5031geb': 1, 'skywood-sk5031ges': 1, 'skywood-sk6031geb': 1, 'skywood-skm20-e70': 2, 'skywood-skm23-e80': 3, 'skywood-bimwo-skq25n-e8i': 3, 'skywood-bimwo-ski25n': 2, 'skywood-sk-g01': 2, 'skywood-sk-g02': 2, 'skywood-sk-g03': 2, 'skywood-sk-g04': 2, 'skywood-r-02': 1, 'skywood-r-02s': 1, 'skywood-nk-b148': 1, 'skywood-nk-b141': 1, 'skywood-nk-j268': 1, 'skywood-nk-j220b': 1, 'skywood-sk-8823': 1, 'skywood-sk-8870': 1, 'skywood-lc38-white': 1, 'skywood-lc38-silver': 1, 'skywood-lc38t': 1, 'skywood-lc31t': 1, 'skywood-lc32f': 1, 'skywood-lc37f': 1, 'skywood-lcd31f': 1, 'skywood-tea-bar': 1, 'skywood-sk2023-b01': 1, 'skywood-sk2023-b02': 1, 'skywood-sk2023-s04': 1, 'skywood-sk2023-s05': 1, 'skywood-sk2025-b03': 1, 'skywood-sk2025-b05': 1, 'skywood-sk2025-b07': 1, 'skywood-ctf4202tr-l': 5, 'skywood-tf1302': 2, 'skywood-tf2902tr-l': 2, 'skywood-tf4001tr-l': 3, 'skywood-csc-18k': 2, 'skywood-csc-24k': 2, 'skywood-csdc-09k': 2, 'skywood-csdc-24k': 2, 'skywood-boombox-2': 2, 'skywood-boombox-3': 3, 'skywood-uk-r01': 2, 'skywood-uk-r03': 2, 'skywood-uk-r04': 2, 'skywood-uk-r05': 2, 'skywood-uk-r08-600mm': 3, 'skywood-uk-r08-800mm': 3 };
  PRODUCTS.forEach(p => {
    const n = SW_PHOTOS[p.id], m = MU_PHOTOS[p.id];
    if (n) { p.images = Array.from({ length: n }, (_, i) => SWL + p.id + '-' + (i + 1) + '.webp'); p.img = p.images[0]; }
    else if (m) { p.images = Array.from({ length: m }, (_, i) => MUL + p.id + '-' + (i + 1) + '.webp'); p.img = p.images[0]; }
    else if (p.img) p.images = [p.img];
    else p.images = [];
  });
  // Official 2026 retail price list (client file, RETAIL column only): prices for formerly draft models and the spec text for
  // products that had none. Priced products above carry their new price in place. The live database gets the same figures from
  // packages/db/data/retail-prices-2026.json (one-time import in seed.ts --tokens). Former drafts are published.
  const RETAIL_2026 = {
    "mruk-uk59": { description: "Double door, 118 L capacity, top freezer with 30 L, silver, exterior handles." },
    "mruk-uk-50": { description: "Single door, 100 L capacity, silver, external handle, lock & key, storage basket." },
    "mruk-uk-145": { description: "Single door, 290 L capacity, silver, external handle, lock & key, storage basket, sliding glass partition." },
    "mruk-uk-t09": { description: "2.1 speaker, AUX/USB/SD ports, FM radio, Bluetooth, LED lights, remote control." },
    "mruk-uk-5055g3e1": { description: "Four plate cooking range; 50 × 55 cm dimensions; 50 L oven capacity; 3 gas plates & 1 electric hotplate; steel pan supports; automatic electric ignition; gas oven; 60 min timer; rotisserie function; black & silver options." },
    "mruk-uk-6134-ge": { description: "Four plate cooktop, 3 gas plates & 1 electric induction plate, polished tempered glass top, heavy cast iron pan supports, optional table-top and inbuilt installation types, automatic electric ignition." },
    "mruk-uk-2500q": { description: "Gasoline generator, 2.0 kVA max power output, automatic/key starter option, 12 V & 8.3 A DC power output, 220 V & 8 A AC power output, 15 L fuel tank capacity, 12 hours max continuous operation time." },
    "mruk-uk-t05": { price: 160000, description: "2.1 speaker, AUX/USB/SD ports, FM radio, Bluetooth, remote control, AC/DC power inputs.", features: ["2.1 speaker", "AUX/USB/SD ports", "FM radio", "Bluetooth"] },
    "mruk-uk-t11": { price: 290000, description: "5.1 speaker, 4 tower speakers, AUX/USB/SD ports, FM radio, Bluetooth, remote control." },
    "mruk-uk-s17": { price: 260000, description: "3.1 speaker, twin tower speakers, AUX/USB/SD ports, FM radio, Bluetooth, LED lights, remote control." },
    "mruk-uk-ge1": { price: 250000, description: "Four plate cooktop, 3 gas plates & 1 electric hotplate, polished tempered glass top, heavy cast iron pan supports, optional table-top and inbuilt installation types, automatic electric ignition." },
    "mruk-uk-se1": { price: 230000, description: "Four plate cooktop, 3 gas plates & 1 electric hotplate, polished stainless steel top, heavy cast iron pan supports, optional table-top and inbuilt installation types, automatic electric ignition." },
    "skywood-q9": { description: "Dual 15 inch speakers, mic input, Bluetooth/FM/SD/USD ports, party LED lights, free microphone." },
    "skywood-q10": { description: "15 inch speaker, mic input, Bluetooth/FM/SD/USD ports, party pole stand mount support, free microphone." },
    "skywood-b-09": { description: "600 W power, wireless, Bluetooth, silver, remote control, wall mount support, optical cable port, HDMI/AUX/USB ports. FM radio, black glass finish, LED lighting, dual top speakers." },
    "skywood-sb-12": { description: "350 W power, Bluetooth, black & silver color options, remote control, wall mount support, optical cable port, HDMI/AUX/USB ports." },
    "skywood-s-06": { description: "3.1 speaker, AUX/USB/SD ports, FM radio, Bluetooth, LED lights, AC/DC power options, heavy bass." },
    "skywood-boombox-3": { description: "Portable rechargeable speaker, 120 W power, IPX6 water resistance, 15000mAh battery, 8-10 hrs playback time, rechargeable wireless karaoke microphone, USB/FM radio/SD card/AUX/mic input support, bass boost feature, LED lighting, ink black/ivory white/klein blue/red color options." },
    "skywood-sky-32-0bi": { description: "French type, 320 L capacity, bottom freezer with 150 L, total no frost, black inox, multi settings control, touch control panel, recessed handles." },
    "skywood-sky-50-5bi": { description: "Multi-door, 505 L capacity, bottom freezer with 207 L, total no frost, black inox, multi settings control, touch control panel, recessed handles." },
    "skywood-sky-24-6bi": { description: "Double door, combi type, 246 L capacity, bottom freezer with 95 L, total no frost, black inox, 2.5 L water dispenser, recessed handles." },
    "skywood-sky-17-3bg": { description: "Single door, 173 L capacity, top freezer compartment with 27 L, black glass, recessed handle." },
    "skywood-sky-13-8": { description: "Double door, 158 L capacity, top freezer with 50 L, white & silver color options, recessed handles." },
    "skywood-sky-25-0cf": { description: "Single door, 250 L capacity, silver, external handle, lock & key, storage basket." },
    "skywood-sky-em19a01": { description: "Built-in model; 70 L oven capacity; 11 heating functions including airfry & defrost; 60 × 60 dimension (cm); oven lighting; 12 hour timer; convectional fan cooking mode; removable inner glass; LED display function; digital touch control panel; free accessories (enamel tray, grill rack, air fry basket and rotisserie)." },
    "skywood-skm-e9a": { description: "Table-top model; 30 L capacity; grill function; black colour; digital controls; inbuilt preset cook models; timer with up to 100 min; 315 mm turntable glass tray; 5 variable power level settings; 950 W microwave power output; external handle." },
    "skywood-r10": { description: "60 cm wide; flat top series; front black glass with touch panel; 3-speed hand sensor switch; stainless steel finish; LED light; powerful dual-type AC motor; 3 pcs baffle filter + oil collector; outlet vent option; aluminium suction pipe (1.5m); minimum noise level." },
    "skywood-multi-purpose-blender-p5a": { description: "1600 W powerful motor; heavy duty commercial blender; food processor; chopping, kneading, emulsifying, fine slicing and shredding; 8-in-1 function (With chopper, grinder, slicer and accessories); 2L Polycarbonate Jar & 1L processing bowl & grinder Jar; vortex technology with 8 SUS blades for fast & efficient operation; safety lock system; variable speed settings; overheat protection to prevent burnout." },
    "skywood-sk-20s03": { description: "2.2 L capacity; auto shut off; dark stainless steel body; dry-boil safety protection; double layer for heat preservation; illuminated on/off switch; auto-shut off; 2200 W power for rapid boil." },
    "skywood-tf4201trl": { description: "Tower fan, 42 inch fan, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, black titanium color." },
    "skywood-ctf4203-black": { description: "Cooling tower fan, 42 inch fan, 3.5 L tank for ice box cooling, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, dark titanium/white color options." },
    "skywood-af4204": { description: "Air purifier & bladeless fan, 42 inch fan with 48 W DC motor, dust particle sensor (PM2.5)ambient air indicator, 2 in 1 carbon HEPA13 filter, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, white color." },
    "skywood-ac2401": { description: "Air cooler, 24 inch fan, 6 L tank for ice box cooling, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, white color." },
    "skywood-sky-12-5": { price: 620000 },
    "skywood-sky-14-2": { price: 730000, description: "Double door, combi type, 160 L capacity, bottom freezer with 68 L, silver, recessed handles.", features: ["Double door", "Combi type", "160 L capacity", "Bottom freezer with 68 L"] },
    "skywood-sky-177-biwd": { price: 680000 },
    "skywood-sky-24-6wd": { price: 1040000 },
    "skywood-sky-10-0cf": { price: 480000 },
    "skywood-sky-15-0cf": { price: 590000 },
    "skywood-sky-20-0cf": { price: 680000 },
    "skywood-ed25a01": { price: 980000 },
    "skywood-em04a05": { price: 1010000 },
    "skywood-em10a02": { price: 810000 },
    "skywood-em10a04": { price: 850000 },
    "skywood-nk-b148": { price: 80000 },
    "skywood-nk-b141": { price: 100000 },
    "skywood-nk-j268": { price: 200000 },
    "skywood-sk-8823": { price: 50000, description: "1.8 L capacity; auto shut off; dark stainless steel body; dry-boil safety protection; double layer for heat preservation; illuminated on/off switch; auto-shut off; 2200 W power for rapid boil.", features: ["1.8 L capacity", "Auto shut off", "Dark stainless steel body", "Dry-boil safety protection"] },
    "skywood-sk-8870": { price: 50000, description: "1 L capacity; auto shut off; dark stainless steel body; dry-boil safety protection; double layer for heat preservation; illuminated on/off switch; auto-shut off; 2200 W power for rapid boil.", features: ["1 L capacity", "Auto shut off", "Dark stainless steel body", "Dry-boil safety protection"] },
    "skywood-boombox-2": { price: 270000, description: "Portable rechargeable speaker, 80 W power, IPX6 water resistance, 15000mAh battery, 8-10 hrs playback time, wireless karaoke microphone, USB/FM radio/SD card/AUX/mic input support, bass boost feature, LED lighting, ink black/ivory white/klein blue/red color options.", features: ["Portable rechargeable speaker", "80 W power", "IPX6 water resistance", "15000mAh battery"] },
    "skywood-tf1302": { price: 60000, description: "Tower fan, table-top design, 13 inch fan, variable speed modes, 120° oscillation, white color.", features: ["Tower fan", "Table-top design", "13 inch fan", "Variable speed modes"] },
    "skywood-tf2902tr-l": { price: 140000, description: "Tower fan, 30 inch fan, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, white color.", features: ["Tower fan", "30 inch fan", "Variable speed & wind mode", "12 hour timer"] },
    "skywood-tf4001tr-l": { price: 180000, description: "Tower fan, 40 inch fan, variable speed & wind mode, 12 hour timer, 120° oscillation, LED display, remote control, white color.", features: ["Tower fan", "40 inch fan", "Variable speed & wind mode", "12 hour timer"] }
  };
  PRODUCTS.forEach(p => {
    const r = RETAIL_2026[p.id];
    if (!r) return;
    if (r.price) { p.price = r.price; p.draft = false; p.fromDraft = true; p.hidden = false; }
    if (r.description && !p.description) p.description = r.description;
    if (r.features && !(p.features && p.features.length)) p.features = r.features;
  });
  // Short product descriptions (2026-01), written only from the client's websites, the official 2026 price list and the catalogue
  // (source per product: packages/db/data/product-descriptions-2026.json). Fills an empty description or the raw price-list spec
  // text; never replaces other copy. The live database gets the same text from that file (one-time import in seed.ts --tokens).
  const DESC_2026 = {
    "mruk-uk-f275-58-5di0wd": "The UK F275-58-5DI0WD is a French style refrigerator from Mr UK. It is listed as energy saving.",
    "mruk-uk-f215-30-4dl-wd": "The UK F215-30-4DL-WD is a side by side refrigerator from Mr UK. It has a water dispenser and is listed as energy saving.",
    "mruk-uk-f143-27-0wd": "The UK F143-27-0WD is a double door refrigerator from Mr UK. It has a 2 L water dispenser and is listed as energy saving.",
    "mruk-uk-f120-20-2diwd": "The UK F120-20-2DIWD is a double door refrigerator from Mr UK. It includes a 2 L water dispenser.",
    "mruk-uk59": "A double door refrigerator with a total capacity of 118 L. The top freezer holds 30 L, and the cabinet is silver with exterior handles. It is listed as energy saving.",
    "mruk-uk-f47-094i": "The UK F47-094I is a single door refrigerator from Mr UK. It is listed as energy saving.",
    "mruk-uk-50": "A single door chest freezer with a capacity of 100 L, finished in silver. It has an external handle, lock and key, and a storage basket.",
    "mruk-uk-145": "A single door chest freezer with a capacity of 290 L, finished in silver. It has an external handle, lock and key, a storage basket and a sliding glass partition.",
    "mruk-uk-55-smart": "The UK 55 SMART is a 55-inch smart TV from Mr UK. It has a frameless, slim design and runs on AC and DC power.",
    "mruk-uk-43-smart": "The UK 43 SMART is a 43-inch smart TV from Mr UK. It has a frameless design, runs on AC and DC power, and supports a CAM card.",
    "mruk-uk-43": "The UK 43 is a 43-inch frameless LED TV from Mr UK. It runs on AC and DC power and supports a CAM card.",
    "mruk-uk-32-smart": "The UK 32 SMART is a 32-inch smart TV from Mr UK. It has a frameless design, runs on AC and DC power, and supports a CAM card.",
    "mruk-uk-x-15": "The UK X-15 is a subwoofer sound system with separate bass, treble and mid controls. It plays through FM, Bluetooth or AUX, and comes with two professional microphones and a Type-C rechargeable battery. It also has moving tyres, a remote control and AC/DC power.",
    "mruk-uk-t09": "A 2.1 speaker system with AUX, USB and SD ports, FM radio and Bluetooth. It has LED lights and comes with a remote control.",
    "mruk-2024r": "A top load water dispenser with a cabinet compartment underneath. It has hot and cold taps.",
    "mruk-2024-m": "A top load water dispenser with a fridge compartment. It has hot and cold taps.",
    "mruk-uk-5055g3e1": "A four plate cooking range measuring 50 × 55 cm, with a 50 L gas oven. It has three gas plates and one electric hotplate, steel pan supports and automatic electric ignition. A 60-minute timer and a rotisserie function are included, and it comes in black or silver.",
    "mruk-uk-6134-ge": "A four plate cooktop with three gas plates and one electric induction plate. It has a polished tempered glass top, heavy cast iron pan supports and automatic electric ignition. It can be installed table-top or built in.",
    "mruk-g-7302": "The G 7302 is a gas hob from Mr UK with automatic ignition and a timer.",
    "mruk-uk-g5500q": "The UK G5500Q is a generator from Mr UK with a 4-stroke engine and a key starter. Its maximum operating time is listed as 12 hours.",
    "mruk-uk-g3500q": "The UK G3500Q is a generator from Mr UK with a 4-stroke engine and a key starter. Its maximum operating time is listed as 12 hours.",
    "mruk-uk-2500q": "A gasoline generator with a maximum power output of 2.0 kVA and an automatic or key starter option. It provides 220 V / 8 A AC and 12 V / 8.3 A DC output, has a 15 L fuel tank and can run up to 12 hours continuously.",
    "mruk-uk-1500": "The UK 1500 is a generator from Mr UK. It is listed as easy to start and maintain, with minimal noise, high durability and optimised fuel usage.",
    "mruk-mruk-engine-170f": "The mrUK Engine 170F is an engine with a modern carburettor and fast mechanical ignition. It is listed for heavy power performance.",
    "mruk-sewage-water-pump-5hp": "A 5 HP sewage water pump from Mr UK.",
    "mruk-heavy-duty-water-pump-13hp": "A 13 HP heavy duty water pump from Mr UK.",
    "mruk-submissible-pump": "A submersible pump with a corrosion-resistant stainless steel body and an energy-efficient motor. It is listed for high water lifting capacity and low noise operation, and as suitable for deep boreholes and wells.",
    "mruk-surface-pump": "A surface pump with an energy-efficient motor and a durable, rust-resistant body. It is listed for strong water pressure and low noise operation, and for easy installation and maintenance.",
    "mruk-sprayer-pump-wx-6c": "The WX 6C is a sprayer pump with a durable heavy-duty body and strong chemical resistance. It is listed for high pressure spraying and efficient water flow, and as suitable for agricultural spraying with pesticides and fertilizers. It is designed for easy maintenance.",
    "mruk-pump-control": "An automatic pump control that starts and stops the pump automatically. It provides dry-run protection, overload and voltage protection, and water level monitoring.",
    "mruk-uk-90wm": "The UK 90WM is a 9 kg washing machine from Mr UK. It is listed as water saving and energy saving.",
    "mruk-uk-7owm": "The UK 7OWM is a 7 kg inverter washing machine from Mr UK. It is listed as water saving, energy saving and energy efficient, and as lightweight and small in size.",
    "mruk-uk-t05": "A 2.1 speaker system with AUX, USB and SD ports, FM radio and Bluetooth. It comes with a remote control and has AC and DC power inputs.",
    "mruk-uk-t11": "A 5.1 speaker system with four tower speakers. It has AUX, USB and SD ports, FM radio and Bluetooth, and comes with a remote control.",
    "mruk-uk-s17": "A 3.1 speaker system with twin tower speakers. It has AUX, USB and SD ports, FM radio and Bluetooth, plus LED lights and a remote control.",
    "mruk-uk-ge1": "A four plate cooktop with three gas plates and one electric hotplate. It has a polished tempered glass top, heavy cast iron pan supports and automatic electric ignition. It can be installed table-top or built in.",
    "mruk-uk-se1": "A four plate cooktop with three gas plates and one electric hotplate. It has a polished stainless steel top, heavy cast iron pan supports and automatic electric ignition. It can be installed table-top or built in.",
    "skywood-q9": "A party speaker with dual 15 inch speakers and a microphone input. It connects by Bluetooth, FM, SD and USB, has party LED lights and comes with a free microphone.",
    "skywood-q10": "A rechargeable 15 inch speaker with a microphone input. It connects by Bluetooth, FM, SD and USB, supports a party pole stand mount and comes with a free microphone.",
    "skywood-b-09": "A 600 W wireless soundbar with Bluetooth and FM radio, in a black glass finish with silver and dual top speakers. It has LED lighting, a remote control and wall mount support, plus optical cable, HDMI, AUX and USB ports.",
    "skywood-sb-12": "A 350 W soundbar with Bluetooth, available in black and silver. It has a remote control, wall mount support, and optical cable, HDMI, AUX and USB ports.",
    "skywood-s-06": "A 3.1 speaker system with heavy bass. It has AUX, USB and SD ports, FM radio, Bluetooth and LED lights, with AC and DC power options.",
    "skywood-boombox-3": "A portable rechargeable speaker with 120 W power and IPX6 water resistance. Its 15000 mAh battery gives 8 to 10 hours of playback, and it includes a rechargeable wireless karaoke microphone. It supports USB, FM radio, SD card, AUX and microphone input, has a bass boost feature and LED lighting, and comes in ink black, ivory white, klein blue or red.",
    "skywood-sky-32-0bi": "A French style refrigerator with total no frost cooling and a bottom freezer, in black inox. It has a touch control panel with an external LED display, electronic temperature control and recessed handles. Listed functions include eco/holiday, super freeze, child lock and a door open alarm, plus an ice maker.",
    "skywood-sky-50-5bi": "A multi-door refrigerator with total no frost cooling and a bottom freezer, in black inox. It has a touch digital display, a convertible fresh and frozen zone (-20 C to 5 C) and a triple inverter system. It has interior LED lighting for the fridge and freezer and is designed to fit flush in a kitchen.",
    "skywood-sky-24-6bi": "A double door combi refrigerator with total no frost cooling and a bottom freezer, in black inox. It has a 2.5 L water dispenser, electronic temperature control, a large crisper drawer and recessed handles. The door is reversible.",
    "skywood-sky-17-3bg": "A single door refrigerator with a top freezer compartment and a black glass finish. It has semi-automatic defrost, tempered glass shelves, a large crisper drawer, interior LED lighting and a recessed handle.",
    "skywood-sky-13-8": "A double door top mount refrigerator with a top freezer and mechanical temperature control. It has interior LED lighting, glass and wire shelves, a crystal crisper drawer, door balconies and a reversible door. It comes in white and silver options.",
    "skywood-sky-25-0cf": "A single door chest freezer with a capacity of 250 L, in silver. It has electronic temperature control with an LED display, a super freezing function, an external handle, lock and key, and a storage basket.",
    "skywood-sk6031ges": "A standing cooker with gas burners, two electric plates and an oven. It has cast iron pan supports, auto ignition, a glass cover, a double glass oven door and an oven with a rotisserie and lamp. A timer covers both the burners and the oven.",
    "skywood-sky-em19a01": "A built-in oven with a 70 L capacity and 60 × 60 cm dimensions. It offers 11 heating functions including air fry and defrost, a 12-hour timer, convectional fan cooking and a digital touch control panel with an LED display. Free accessories are an enamel tray, grill rack, air fry basket and rotisserie.",
    "skywood-skm-e9a": "A table-top 30 L microwave with a grill function, in black. It has digital controls with preset cook modes, a 315 mm turntable glass tray and five power levels. Microwave output is 950 W and it has an external handle.",
    "skywood-r10": "A 60 cm wide flat top range hood in a stainless steel finish with a front black glass touch panel. It has a 3-speed hand sensor switch, LED light and a dual-type AC motor, and uses a 3-piece baffle filter with an oil collector. It includes a 1.5 m aluminium suction pipe and is listed as minimum noise level.",
    "skywood-sk-g05": "A built-in gas hob measuring 600 × 520 mm with a tempered glass cooktop 8 mm thick with a bevelled edge. It has AC ignition, copper and aluminium burners, metal knobs with a safety device and heavy cast iron pan supports.",
    "skywood-multi-purpose-blender-p5a": "A heavy duty commercial blender and food processor with an 8-in-1 function, including chopper, grinder and slicer accessories. It handles chopping, kneading, emulsifying, fine slicing and shredding, using vortex technology with 8 stainless steel blades. It comes with a 2 L polycarbonate jar, a 1 L processing bowl and a grinder jar, with a safety lock, variable speeds and overheat protection.",
    "skywood-sk-20s03": "A 2.2 L electric kettle with a dark stainless steel body and a double layer for heat preservation. It has 2200 W power for rapid boiling, auto shut off, dry-boil safety protection and an illuminated on/off switch.",
    "skywood-lc38-black": "A tabletop water dispenser with hot, cold and room temperature water, operated by three push buttons. It has a 0.8 L hot tank, 420 W heating and 100 W compressor cooling, and runs on 220 V, 50/60 Hz.",
    "skywood-tf4201trl": "A 42 inch tower fan with variable speed and wind modes and a 12-hour timer. It oscillates 120 degrees and has an LED display and a remote control. It is finished in black titanium.",
    "skywood-ctf4203-black": "A 42 inch cooling tower fan with a 3.5 L tank for ice box cooling. It has variable speed and wind modes, a 12-hour timer, 120 degree oscillation, an LED display and a remote control. It comes in dark titanium or white.",
    "skywood-af4204": "A bladeless fan with an air purifier, with a 42 inch fan and a 48 W DC motor. It has a PM2.5 dust particle sensor with an ambient air indicator and a 2-in-1 carbon HEPA13 filter. It offers variable speed and wind modes, a 12-hour timer, 120 degree oscillation, an LED display and a remote control, in white.",
    "skywood-ac2401": "An air cooler with a 24 inch fan and a 6 L tank for ice box cooling. It has variable speed and wind modes, a 12-hour timer, 120 degree oscillation, an LED display and a remote control, in white.",
    "skywood-csdc-12k": "A 12,000 BTU inverter air conditioner from the Grace white series, using R410a refrigerant on 220-240 V / 50 Hz. It includes 3 m copper pipes, a double anti-corrosion outdoor unit, a hidden display and offline voice control.",
    "skywood-csdc-18k": "An 18,000 BTU inverter air conditioner from the Grace black series, using R410a refrigerant on 220-240 V / 50 Hz. It includes 3 m copper pipes, a double anti-corrosion outdoor unit, a hidden display and offline voice control.",
    "skywood-csc-09k": "A 9,000 BTU on/off air conditioner from the Moon series, using R410a refrigerant on 220-240 V / 50 Hz. It includes 3 m copper pipes, a double anti-corrosion outdoor unit and a hidden display.",
    "skywood-csc-12k": "A 12,000 BTU on/off air conditioner from the Moon series, using R410a refrigerant on 220-240 V / 50 Hz. It includes 3 m copper pipes, a double anti-corrosion outdoor unit and a hidden display.",
    "skywood-xqb100-1729az": "A 12 kg top load washing machine with a universal motor, on 220-240 V / 50 Hz. It has one water inlet and a drain pump, a metal body with a grey body and panel, and a 1.6 m black BS power cord.",
    "skywood-sky-12-5": "A double door top mount refrigerator with a total capacity of 125 L, in white and silver options. It has mechanical temperature control, interior LED lighting, glass and wire shelves, a crystal crisper drawer, a reversible door and recessed handles.",
    "skywood-sky-14-2": "A double door combi refrigerator with a total capacity of 160 L and a 68 L bottom freezer. It is finished in silver and has recessed handles.",
    "skywood-sky-177-biwd": "A single door refrigerator in shining inox with a top freezer compartment and a 2 L water dispenser. It has semi-automatic defrost, tempered glass shelves, a large crisper drawer, interior LED lighting and a recessed handle.",
    "skywood-sky-24-6wd": "A double door combi refrigerator in black inox with a bottom freezer and a 2.5 L water dispenser. It has electronic temperature control, interior LED lighting, tempered glass shelves, a crystal crisper drawer, crystal freezer drawers and a reversible door.",
    "skywood-sky-10-0cf": "A single door chest freezer with a capacity of 100 L, in silver. It has electronic temperature control with an LED display, a super freezing function, an external handle, lock and key, and a storage basket.",
    "skywood-sky-15-0cf": "A single door chest freezer with a capacity of 150 L, in silver. It has electronic temperature control with an LED display, a super freezing function, an external handle, lock and key, and a storage basket.",
    "skywood-sky-20-0cf": "A single door chest freezer with a capacity of 200 L, in silver. It has electronic temperature control with an LED display, a super freezing function, an external handle, lock and key, and a storage basket.",
    "skywood-ed25a01": "A built-in oven with a 70 L capacity and 60 × 60 cm dimensions. It offers 11 heating functions including air fry and defrost, a 12-hour timer, convectional fan cooking and digital dual control knobs with an LED function. Free accessories are an enamel tray, grill rack, air fry basket and rotisserie.",
    "skywood-em04a05": "A built-in oven with a 70 L capacity and 60 × 60 cm dimensions. It offers 11 heating functions including air fry and defrost, preset cook modes, a 12-hour timer and convectional fan cooking, with a digital touch control panel and LED display. Free accessories are an enamel tray, grill rack, air fry basket and rotisserie.",
    "skywood-em10a02": "A built-in oven with a 70 L capacity and 60 × 60 cm dimensions. It offers 11 heating functions including air fry and defrost, a 12-hour timer and convectional fan cooking, controlled by three manual knobs for cook mode, thermostat and timer. Free accessories are an enamel tray, grill rack, air fry basket and rotisserie.",
    "skywood-em10a04": "A built-in oven with a 70 L capacity and 60 × 60 cm dimensions. It offers 11 heating functions including air fry and defrost, a 12-hour timer and convectional fan cooking, with a digital touch control panel, dual control knobs and an LED display. Free accessories are an enamel tray, grill rack, air fry basket and rotisserie.",
    "skywood-nk-b148": "A 2-in-1 blender with a 1.25 L glass jug and a glass grinder. It has multiple blending speeds with a pulse mode and a 500 W power rating, in stainless steel on black.",
    "skywood-nk-b141": "A 3-in-1 blender with a 2 L jar, a chopper bowl and a grinder jar. It has multiple blending modes with a pulse mode and a 700 W power rating, in matte black.",
    "skywood-nk-j268": "An all-purpose 4-in-1 juice extractor with a 1 L juice jar and a 1.5 L residue jar. It also includes a 1 L glass jar, a glass grinder jar and a glass chopper. It has a 700 W power rating, a 65 mm juicer feed diameter and a smooth stainless steel handle and body.",
    "skywood-sk-8823": "A 1.8 L electric kettle with a dark stainless steel body and a double layer for heat preservation. It has 2200 W power for rapid boiling, auto shut off, dry-boil safety protection and an illuminated on/off switch.",
    "skywood-sk-8870": "A 1 L electric kettle with a dark stainless steel body and a double layer for heat preservation. It has 2200 W power for rapid boiling, auto shut off, dry-boil safety protection and an illuminated on/off switch.",
    "skywood-boombox-2": "A portable rechargeable speaker with 80 W power and IPX6 water resistance. Its 15000 mAh battery gives 8 to 10 hours of playback, and it works with a wireless karaoke microphone. It supports USB, FM radio, SD card, AUX and microphone input, has a bass boost feature and LED lighting, and comes in ink black, ivory white, klein blue or red.",
    "skywood-tf1302": "A table-top tower fan with a 13 inch fan and variable speed modes. It oscillates 120 degrees and is finished in white.",
    "skywood-tf2902tr-l": "A tower fan with a 30 inch fan, variable speed and wind modes and a 12-hour timer. It oscillates 120 degrees and has an LED display and a remote control, in white.",
    "skywood-tf4001tr-l": "A tower fan with a 40 inch fan, variable speed and wind modes and a 12-hour timer. It oscillates 120 degrees and has an LED display and a remote control, in white.",
  };
  PRODUCTS.forEach(p => {
    const d = DESC_2026[p.id];
    if (d && (!p.description || (RETAIL_2026[p.id] && p.description === RETAIL_2026[p.id].description))) p.description = d;
  });
  // Client decision (Dec 2026): every product with a price is published with starting stock 10 (photos or not). Products with no
  // price stay hidden drafts until the client supplies one.
  PRODUCTS.forEach(p => { if (p.price > 0) { p.stock = 10; p.hidden = false; } });
  // Brand showrooms: phone '' until the client confirms the number (the store shows "Phone number coming soon").
  const SUPPLIERS = [
    { city: 'Dar es Salaam', area: 'Kariakoo', type: 'Regional showroom and service centre', phone: '', hours: 'Mon–Sat 8:00–19:00', lat: -6.822768, lng: 39.272055, brands: ['mruk', 'skywood'] },
    { city: 'Dar es Salaam', area: 'Mikocheni', type: 'Authorised dealer', phone: '', hours: 'Mon–Sat 9:00–18:00', lat: -6.7615, lng: 39.2447, brands: ['skywood'] },
    { city: 'Dar es Salaam', area: 'Mbagala', type: 'Authorised dealer', phone: '', hours: 'Mon–Sat 8:30–18:30', lat: -6.9043, lng: 39.2755, brands: ['mruk'] },
    { city: 'Arusha', area: 'Central', type: 'Showroom and service centre', phone: '', hours: 'Mon–Sat 8:30–18:00', lat: -3.3869, lng: 36.6830, brands: ['mruk', 'skywood'] },
    { city: 'Mwanza', area: 'Nyamagana', type: 'Showroom', phone: '', hours: 'Mon–Sat 8:30–18:00', lat: -2.5164, lng: 32.9175, brands: ['mruk', 'skywood'] },
    { city: 'Mbeya', area: 'Mwanjelwa', type: 'Authorised retailer', phone: '', hours: 'Mon–Sat 8:30–18:00', lat: -8.9094, lng: 33.4608, brands: ['mruk', 'skywood'] },
    { city: 'Zanzibar', area: 'Stone Town', type: 'Authorised retailer', phone: '', hours: 'Mon–Sat 9:00–18:00', lat: -6.1659, lng: 39.2026, brands: ['skywood'] },
    { city: 'Moshi', area: 'Town', type: 'Authorised retailer', phone: '', hours: 'Mon–Sat 8:30–18:00', lat: -3.3348, lng: 37.3404, brands: ['mruk'] },
    // Authorised dealers for both brands (client list, Nov 2026). Map pins are approximate town/landmark positions until exact Google Maps pins are supplied.
    { name: 'Ngumba Household', city: 'Masasi', area: 'Mkuti, behind NBC Bank', type: 'Authorised dealer · free delivery', phone: '+255 621 591 191', hours: 'Call to confirm opening hours', lat: -10.727, lng: 38.7995, brands: ['mruk', 'skywood'] },
    { name: 'Boys Electronics', city: 'Tunduru', area: 'Mkabara, near the old bus stand', type: 'Authorised dealer', phone: '+255 763 181 992', hours: 'Call to confirm opening hours', lat: -11.101, lng: 37.352, brands: ['mruk', 'skywood'] },
    { name: 'SAS Electronics', city: 'Mtwara', area: 'Stand ya Zamani (old bus stand)', type: 'Authorised dealer', phone: '+255 717 211 176', hours: 'Call to confirm opening hours', lat: -10.2736, lng: 40.1828, brands: ['mruk', 'skywood'] },
    { name: 'Chilindima (King Condo)', city: 'Mtwara', area: 'Soko Kuu (central market)', type: 'Authorised dealer', phone: '+255 787 062 511', hours: 'Call to confirm opening hours', lat: -10.2699, lng: 40.1843, brands: ['mruk', 'skywood'] },
    { name: 'Real Electronic', city: 'Morogoro', area: 'Morogoro Mjini (town centre)', type: 'Authorised dealer', phone: '+255 718 809 672', hours: 'Call to confirm opening hours', lat: -6.8235, lng: 37.6612, brands: ['mruk', 'skywood'] },
    { name: 'Tumain Electronics', city: 'Kilombero', area: 'Ruaha', type: 'Authorised dealer', phone: '+255 715 645 235', hours: 'Call to confirm opening hours', lat: -7.7, lng: 36.96, brands: ['mruk', 'skywood'] },
    { name: 'Ngowi Electronics', city: 'Dodoma', area: 'One-way, Barabara ya Saba', type: 'Authorised dealer', phone: '0658 667 9998', hours: 'Call to confirm opening hours', lat: -6.1722, lng: 35.7419, brands: ['mruk', 'skywood'] },
    { name: 'Lukona Electronics', city: 'Ifakara', area: 'Ifakara, Morogoro', type: 'Authorised dealer', phone: '+255 783 242 251', hours: 'Call to confirm opening hours', lat: -8.1333, lng: 36.6833, brands: ['mruk', 'skywood'] },
    { name: 'Aisha Electronics', city: 'Igunga', area: 'Igunga, Tabora', type: 'Authorised dealer', phone: '+255 776 484 160', hours: 'Call to confirm opening hours', lat: -4.2833, lng: 33.8667, brands: ['mruk', 'skywood'] },
    { name: 'Alex Electronics', city: 'Nzega', area: 'Nzega, Tabora', type: 'Authorised dealer', phone: '+255 756 802 632', hours: 'Call to confirm opening hours', lat: -4.2167, lng: 33.1833, brands: ['mruk', 'skywood'] },
    { name: 'Jay Home of Electronic', city: 'Dodoma', area: 'Dodoma town', type: 'Authorised dealer', phone: '+255 672 207 510', hours: 'Call to confirm opening hours', lat: -6.173, lng: 35.747, brands: ['mruk', 'skywood'] },
    { name: 'Mbango Music Sound', city: 'Kasulu', area: 'Kasulu, Kigoma', type: 'Authorised dealer', phone: '+255 766 095 331', hours: 'Call to confirm opening hours', lat: -4.5767, lng: 30.1, brands: ['mruk', 'skywood'] },
    { name: 'Kweka Electronics', city: 'Dodoma', area: 'Mwangaza Road', type: 'Authorised dealer', phone: '+255 755 448 648', hours: 'Call to confirm opening hours', lat: -6.178, lng: 35.75, brands: ['mruk', 'skywood'] },
    { name: 'George Matelephone Electronics', city: 'Tabora', area: 'Opposite Soko Kuu la Mbolea', type: 'Authorised dealer', phone: '+255 788 592 768', hours: 'Call to confirm opening hours', lat: -5.0206, lng: 32.805, brands: ['mruk', 'skywood'] }
  ];
  const DEFAULT_CMS = {
    mruk: {
      // Social profiles (Admin › CMS › Social links), confirmed by the client.
      social: { instagram: 'https://www.instagram.com/mruklimited/', facebook: 'https://www.facebook.com/mruklimited/' },
      // About page (Admin › CMS › About). Story from the company's own published profile; awards from the client's awards sheet (Nov 2026).
      about: {
        headline: 'Proudly Tanzanian home appliances since 2011',
        intro: 'Mr UK is a Tanzanian home appliance brand founded in Dar es Salaam in 2011. From our head office in Kariakoo we supply homes, farms and businesses across the country.',
        story: 'Mr UK started in 2011 in Kariakoo, Dar es Salaam, with a simple aim: appliances that Tanzanian families can afford, rely on and get serviced close to home.\n\nToday we are among the leading distributors of home and domestic appliances in Tanzania. Our range covers refrigeration, kitchen and laundry appliances, televisions and sound systems, generators, and agricultural equipment such as water pumps and sprayers.\n\nOur head office is on Magila and Likoma Street in Kariakoo, with branches in Arusha, Dodoma, Mwanza and Kilimanjaro. Through authorised dealers our products also reach customers across Eastern and Central Africa.\n\nWe grow by keeping to the same priorities: good design and quality, integrity in how we trade, and customers who are satisfied long after the sale.',
        facts: [
          { label: 'Founded', value: '2011, Dar es Salaam' },
          { label: 'Head office', value: 'Kariakoo, Dar es Salaam' },
          { label: 'Branches', value: 'Arusha, Dodoma, Mwanza, Kilimanjaro' },
          { label: 'Reach', value: 'Eastern and Central Africa' },
          { label: 'Quality', value: 'ISO 9001:2015 certified' },
        ],
        activities: [
          { title: 'Home appliances', text: 'Fridges, freezers, cookers, washing machines and small kitchen appliances for everyday family use.' },
          { title: 'Entertainment systems', text: 'Televisions, speakers and sound systems for homes, events and businesses.' },
          { title: 'Power and agriculture', text: 'Generators, water pumps, sprayers and engines that keep farms and small businesses working.' },
          { title: 'Dealer network', text: 'Showrooms and authorised dealers across Tanzania, so customers can see products and collect close to home.' },
          { title: 'After-sales service', text: 'Warranty, spare parts and support from our own team after you buy.' },
        ],
        awards: [
          { title: 'Home Appliance Supplier of the Year', org: 'Africa Company of the Year Awards', year: '2026', recipient: 'MR UK Corporation', img: '/img/awards/africa-company-of-the-year-2026.webp' },
          { title: 'Outstanding Home Appliance Brand of the Year', org: 'East Africa Building and Construction (EABC) Awards', year: '2025', recipient: 'Mr UK Tanzania Limited', img: '/img/awards/eabc-awards-2025.webp' },
          { title: 'CEO/MD of the Year', org: 'The Top 100 Awards', year: '2025', recipient: 'Profile Beda Masawe, MR UK Corporation', img: '/img/awards/top-100-awards-2025.webp' },
        ],
        // Photo and biography to come from the client (Admin › CMS › About › Leadership).
        leaders: [{ name: 'Profile Beda Masawe', role: 'Chairperson, MR UK Corporation', bio: 'Named CEO/MD of the Year at The Top 100 Awards 2025.', img: '' }],
      },
      announcement: 'Take it home today, pay from your salary with Azania Bank Salary Advance',
      hero: [
        { pid: 'mruk-uk-f275-58-5di0wd', eyebrow: 'FRENCH STYLE SERIES', title: 'Freshness starts here.', sub: 'Multi-door cooling built for Tanzanian homes.', img: '' },
        { pid: 'mruk-uk-g3500q', eyebrow: 'G3500Q GENERATOR', title: 'Power through every outage.', sub: 'Up to 12 hours on one tank. Key starter, 4 stroke.', img: '' },
        { pid: 'mruk-sewage-water-pump-5hp', eyebrow: 'AGRICULTURE', title: 'High-flow water, every season.', sub: 'Pumps built for farms, boreholes and sites.', img: '' }
      ],
      megaPromo: { eyebrow: 'LIMITED TIME', title: 'Up to 15% off generators this month', cta: 'Shop generators', cat: 'generators' },
      deals: [
        { title: 'Outage-proof home', items: ['mruk-uk-g3500q', 'mruk-uk-50'], save: 12, tag: 'Bundle' },
        { title: 'Farm water kit', items: ['mruk-sewage-water-pump-5hp', 'mruk-pump-control'], save: 10, tag: 'Bundle' },
        { title: 'Family entertainment', items: ['mruk-uk-55-smart', 'mruk-uk-x-15'], save: 8, tag: 'Bundle' }
      ],
      seo: { title: 'Mr UK — Home of the best quality', desc: 'Refrigerators, TVs, generators and farm equipment. Pay monthly with Azania Bank Salary Advance.', img: '' },
      overrides: {}, custom: []
    },
    skywood: {
      social: { instagram: 'https://www.instagram.com/skywood_tz/' },
      // About page (Admin › CMS › About), from the Skywood brand profile supplied by the client.
      about: {
        eyebrow: 'A home. More distinctly yours.',
        headline: 'Beyond limits. Modern living, redefined.',
        intro: 'Skywood brings together Italian product design, advanced technology and a lasting commitment to performance, for people who never settle for less.',
        story: 'Some things simply belong in your home. They feel right in the space, work beautifully in your daily rituals, and make ordinary moments a little more rewarding.\n\nSkywood was created for those who expect that feeling from the things they choose. Founded to serve the high-end market and people who never settle for less, the brand brings together Italian product design, advanced technology, and a lasting commitment to performance.\n\nThe result is an experience shaped around more than an appliance: the pleasure of a beautifully considered kitchen, the welcome comfort of a cool room, the ease of a well-run home, and the warmth of music shared with people you love.\n\nIn 2023, Skywood officially entered the Tanzanian market, through its exclusive distributor for the African market: an invitation to discover a new expression of modern living, refined in design, thoughtful in function, and made for people with a clear sense of what they want from home.',
        facts: [
          { label: 'Design', value: 'Italian product design' },
          { label: 'In Tanzania since', value: '2023' },
          { label: 'Showrooms', value: 'Dar es Salaam, Arusha, Kahama, Dodoma' }
        ],
        mission: 'To elevate everyday living through thoughtfully designed appliances that unite advanced technology, enduring performance, and a more beautiful experience of home.',
        vision: "To become one of Africa's most admired home appliance brands, bringing a distinctive standard of design, innovation, and care into the homes of those who expect more.",
        values: [
          { title: 'Design that draws you in', text: 'Italian product design brings a considered presence to the spaces you call your own.' },
          { title: 'Technology in tune with life', text: 'Advanced technology should feel intuitive, useful, and quietly impressive in daily use.' },
          { title: 'Performance with presence', text: 'Dependable performance gives you the confidence to enjoy the experience, day after day.' },
          { title: 'Value in every detail', text: 'From the product you select to the support that follows, every interaction reflects the care behind the brand.' }
        ],
        activities: [
          { title: 'Entertainment', text: 'Subwoofers, soundbars, music systems and portable speakers bring richer sound to the moments you share.' },
          { title: 'Refrigeration', text: 'Refrigerators and freezers keep ingredients close at hand and daily routines in effortless flow.' },
          { title: 'The kitchen', text: 'Cookers, ovens, hobs, microwaves, blenders, kettles and water dispensers make room for both the everyday and the inspired.' },
          { title: 'Climate', text: 'Air conditioners, tower fans and air coolers bring welcome comfort to your surroundings.' },
          { title: 'Laundry', text: 'Washing machines lend ease to a task that is part of every home.' }
        ],
        visit: 'The Skywood experience begins at our showroom on Magila Street in Kariakoo, Dar es Salaam, with branches in Arusha, Kahama and Dodoma. Across Tanzania, authorised Skywood distributors bring the collection to business hubs in every region, so wherever you are you can discover the products, explore the details and find the pieces that feel right for your home.',
        closing: 'Skywood. Beyond limits. A home that feels more distinctly yours.',
        // The client confirmed the group's awards are shown on both brands.
        awards: [
          { title: 'Home Appliance Supplier of the Year', org: 'Africa Company of the Year Awards', year: '2026', recipient: '', img: '/img/awards/africa-company-of-the-year-2026.webp' },
          { title: 'Outstanding Home Appliance Brand of the Year', org: 'East Africa Building and Construction (EABC) Awards', year: '2025', recipient: '', img: '/img/awards/eabc-awards-2025.webp' },
          { title: 'CEO/MD of the Year', org: 'The Top 100 Awards', year: '2025', recipient: '', img: '/img/awards/top-100-awards-2025.webp' },
        ],
        leaders: [],
      },
      announcement: 'Beyond limits: pay monthly with Azania Bank Salary Advance',
      hero: [
        { pid: 'skywood-sk6031ges', eyebrow: 'KITCHEN', title: 'Modern living, redefined.', sub: 'Standing cookers with a built-in oven.', img: '' },
        { pid: 'skywood-b-09', eyebrow: 'MUSIC SYSTEMS', title: 'Enjoy the moment.', sub: 'Speakers, soundbars and party systems.', img: '' },
        { pid: 'skywood-tf4201trl', eyebrow: 'TOWER FANS', title: 'Cool, quiet, flexible.', sub: 'Tower fans, coolers and air purifiers.', img: '' }
      ],
      megaPromo: { eyebrow: 'NEW', title: 'Built-in kitchen collection', cta: 'Explore kitchen', cat: 'kitchen' },
      deals: [
        { title: 'Kitchen starter', items: ['skywood-sk6031ges', 'skywood-skm-e9a', 'skywood-sk-20s03'], save: 12, tag: 'Bundle' },
        { title: 'Party ready', items: ['skywood-q9', 'skywood-boombox-3'], save: 10, tag: 'Bundle' },
        { title: 'Beat the heat', items: ['skywood-csdc-12k', 'skywood-tf4201trl'], save: 9, tag: 'Bundle' }
      ],
      seo: { title: 'Skywood — Beyond Limits. Modern Living Redefined.', desc: 'Italian-designed home appliances and sound for modern Tanzanian living: kitchen, refrigeration, climate, laundry and entertainment.', img: '' },
      overrides: {}, custom: []
    }
  };
  const KEY = 'bt-cms-v1', OKEY = 'bt-orders-v1', TKEY = 'bt-tickets-v1';
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('Storage full', e); } window.dispatchEvent(new CustomEvent('bt-change')); };
  const clone = o => JSON.parse(JSON.stringify(o));
  const BT = {
    BRANDS, CATS, SUPPLIERS,
    cms(brand) { const s = read(KEY, {}); return Object.assign(clone(DEFAULT_CMS[brand]), s[brand] || {}); },
    saveCms(brand, patch) { const s = read(KEY, {}); s[brand] = Object.assign({}, s[brand] || {}, patch); write(KEY, s); },
    resetCms(brand) { const s = read(KEY, {}); delete s[brand]; write(KEY, s); },
    products(brand) {
      const c = BT.cms(brand);
      return PRODUCTS.filter(p => p.brand === brand).concat(c.custom || []).map(p => Object.assign({}, p, (c.overrides || {})[p.id] || {})).filter(p => !p.hidden);
    },
    productsAll(brand) {
      const c = BT.cms(brand);
      return PRODUCTS.filter(p => p.brand === brand).concat(c.custom || []).map(p => Object.assign({}, p, (c.overrides || {})[p.id] || {}));
    },
    allProducts() { return BT.products('mruk').concat(BT.products('skywood')); },
    orders() { return read(OKEY, []); },
    addOrder(o) { const l = read(OKEY, []); l.unshift(o); write(OKEY, l.slice(0, 50)); },
    updateOrder(id, patch) { write(OKEY, read(OKEY, []).map(o => o.id === id ? Object.assign({}, o, patch) : o)); },
    tickets() { return read(TKEY, []); },
    addTicket(t) { const l = read(TKEY, []); l.unshift(t); write(TKEY, l.slice(0, 50)); },
    updateTicket(id, patch) { write(TKEY, read(TKEY, []).map(t => t.id === id ? Object.assign({}, t, patch) : t)); },
    user() { return read('bt-user-v1', null); },
    setUser(u) { write('bt-user-v1', u); },
    logout() { try { localStorage.removeItem('bt-user-v1'); } catch (e) {} window.dispatchEvent(new CustomEvent('bt-change')); },
    on(fn) { const h = () => fn(); window.addEventListener('bt-change', h); window.addEventListener('storage', h); return () => { window.removeEventListener('bt-change', h); window.removeEventListener('storage', h); }; },
    readImage(file, max) {
      max = max || 900;
      return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.82)); }; img.onerror = rej; img.src = r.result; }; r.onerror = rej; r.readAsDataURL(file); });
    },
    fmt(n) { return 'TZS ' + Math.round(n).toLocaleString('en-US'); },
    async ai(prompt) {
      if (window.claude && window.claude.complete) { try { return await window.claude.complete(prompt); } catch (e) { console.warn(e); } }
      return null;
    }
  };
  window.BT = BT;
})();
