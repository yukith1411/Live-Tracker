/* =====================================================================
 * LIFESAVER — Configuration, Constants & Emergency Protocols
 * ===================================================================== */

window.LIFESAVER_CONFIG = {
    DEFAULT_CENTER: [78.9629, 20.5937], // India overview
    DEFAULT_ZOOM: 5,

    // Used when GPS is unavailable and the user chooses "Try Demo Location"
    DEMO_LOCATION: {
        lat: 12.9716,
        lng: 77.5946,
        acc: 15,
        label: 'Bengaluru City Center (Demo)'
    },

    OVERPASS_ENDPOINTS: [
        'https://overpass-api.de/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter'
    ],

    OSRM_BASE_URL: 'https://router.project-osrm.org/route/v1/driving',
    NOMINATIM_URL: 'https://nominatim.openstreetmap.org/search',

    TILE_SOURCES: {
        street: {
            tiles: [
                'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'
            ],
            attribution: '© OpenStreetMap contributors'
        },
        light: {
            tiles: [
                'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
                'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
                'https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png'
            ],
            attribution: '© OpenStreetMap contributors © CARTO'
        },
        dark: {
            tiles: [
                'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
                'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
                'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'
            ],
            attribution: '© OpenStreetMap contributors © CARTO'
        }
    },

    // Contextual first-aid checklists for each emergency type
    PROTOCOLS: {
        trauma: {
            badge: 'TRAUMA / ACCIDENT PROTOCOL',
            preferEmergency: true,
            steps: [
                'Ensure the scene is safe from traffic or hazards before approaching.',
                'Apply firm, direct pressure with a clean cloth to control heavy bleeding.',
                'Do not move the patient unless there is an immediate life-threatening danger.',
                'Keep the person warm, calm, and monitor breathing continuously.'
            ]
        },
        cardiac: {
            badge: 'CARDIAC ARREST PROTOCOL',
            preferEmergency: true,
            steps: [
                'Check responsiveness and normal breathing immediately.',
                'Begin chest compressions: push hard and fast (100–120/min) at center of chest.',
                'Send someone to locate the nearest AED and power it on as soon as available.',
                'Continue CPR until professional responders take over.'
            ]
        },
        burn: {
            badge: 'BURN INJURY PROTOCOL',
            preferEmergency: false,
            steps: [
                'Cool the burn gently under cool (not ice-cold) running water for 20 minutes.',
                'Remove tight jewelry or watches near the area before swelling begins.',
                'Do not apply ice, butter, toothpaste, or pop any blisters.',
                'Cover loosely with clean, non-fluffy sterile gauze or cling film.'
            ]
        },
        stroke: {
            badge: 'STROKE (FAST) PROTOCOL',
            preferEmergency: true,
            steps: [
                'Check FAST: Face drooping, Arm weakness, Speech difficulty, Time to call.',
                'Note the exact time symptoms started—doctors rely on this for treatment.',
                'Do not give the person food, water, or oral medications.',
                'Keep them comfortable and lying slightly elevated on one side if drowsy.'
            ]
        },
        general: {
            badge: 'GENERAL EMERGENCY PROTOCOL',
            preferEmergency: false,
            steps: [
                'Stay calm and call 108 (ambulance emergency support) right away.',
                'Share your exact coordinates shown in the location bar above.',
                'Keep the patient comfortable and loosen any tight clothing.',
                'Prepare a list of known allergies or current medications if possible.'
            ]
        }
    },

    // Capability filtering rules used to exclude incompatible specialty hospitals/clinics
    // when an emergency type is selected. Verified entries in data/hospital-capabilities.json
    // always take priority over these heuristics.
    CAPABILITY_RULES: {
        trauma: {
            label: 'Trauma / Accident',
            osmSpecialities: ['trauma', 'emergency', 'surgery', 'orthopaedics', 'orthopedics', 'critical_care'],
            matchPatterns: /trauma|emergency|casualty|accident|multi[\s-]?special|super[\s-]?special|general hospital|government hospital|medical college|kmch|gknm|psg|cmc|apollo|fortis|manipal|aiims|aster|narayana/i,
            excludePatterns: /eye|ophthal|optical|vision|netra|dental|tooth|teeth|smile|ortho\s*care|skin|derma|cosmetic|hair|plastic(?!.*burn)|maternit|gynec|gynaec|women|fertility|ivf|child|pediatr|paediatr|baby|kids|ent\b|ear|nose|ayurved|homeopath|siddha|unani|naturopath|yoga|physio|chiro|psychiat|mental|de[\s-]?addict|rehab|diagnost|lab\b|scan|imaging|x[\s-]?ray|dialysis|kidney\s*only|blood\s*bank|pharmacy|chemist|dispensary|clinic\b|nursing\s*home|vet\b|animal/i
        },
        cardiac: {
            label: 'Cardiac Arrest',
            osmSpecialities: ['cardiology', 'cardiac', 'cardiac_surgery', 'critical_care', 'emergency', 'internal'],
            matchPatterns: /cardiac|cardio|heart|multi[\s-]?special|super[\s-]?special|emergency|general hospital|government hospital|medical college|kmch|gknm|psg|cmc|apollo|fortis|manipal|aiims|aster|narayana/i,
            excludePatterns: /eye|ophthal|optical|vision|netra|dental|tooth|teeth|smile|skin|derma|cosmetic|hair|maternit|gynec|gynaec|women|fertility|ivf|child|pediatr|paediatr|baby|kids|ent\b|ortho|bone|joint|spine|ayurved|homeopath|siddha|unani|naturopath|yoga|physio|psychiat|mental|de[\s-]?addict|rehab|diagnost|lab\b|scan|imaging|blood\s*bank|pharmacy|chemist|dispensary|clinic\b|nursing\s*home|vet\b|animal|primary\s*health|\bphc\b/i
        },
        burn: {
            label: 'Burn Injury',
            osmSpecialities: ['burns', 'burn', 'plastic_surgery', 'trauma', 'emergency', 'critical_care'],
            matchPatterns: /burn|plastic|reconstruct|trauma|emergency|multi[\s-]?special|super[\s-]?special|government hospital|medical college|general hospital|kmch|gknm|psg|cmc|apollo|fortis|manipal|aiims|aster|narayana/i,
            excludePatterns: /eye|ophthal|optical|vision|netra|dental|tooth|teeth|smile|heart\s*centre|cardiac\s*only|ortho|bone|joint|spine|maternit|gynec|gynaec|women|fertility|ivf|child|pediatr|paediatr|baby|kids|ent\b|skin\s*clinic|cosmetic|hair|ayurved|homeopath|siddha|unani|naturopath|yoga|physio|psychiat|mental|de[\s-]?addict|rehab|diagnost|lab\b|scan|imaging|dialysis|blood\s*bank|pharmacy|chemist|dispensary|clinic\b|nursing\s*home|vet\b|animal|primary\s*health|\bphc\b/i
        },
        stroke: {
            label: 'Stroke',
            osmSpecialities: ['neurology', 'neurosurgery', 'stroke', 'critical_care', 'emergency'],
            matchPatterns: /neuro|stroke|brain|multi[\s-]?special|super[\s-]?special|emergency|government hospital|medical college|general hospital|kmch|gknm|psg|cmc|apollo|fortis|manipal|aiims|aster|narayana/i,
            excludePatterns: /eye|ophthal|optical|vision|netra|dental|tooth|teeth|smile|skin|derma|cosmetic|hair|maternit|gynec|gynaec|women|fertility|ivf|child|pediatr|paediatr|baby|kids|ent\b|ortho|bone|joint|ayurved|homeopath|siddha|unani|naturopath|yoga|physio|psychiat|mental|de[\s-]?addict|diagnost|lab\b|scan|blood\s*bank|pharmacy|chemist|dispensary|clinic\b|nursing\s*home|vet\b|animal|primary\s*health|\bphc\b/i
        },
        general: {
            label: 'General Emergency',
            osmSpecialities: [],
            matchPatterns: /hospital|medical|health|care|emergency/i,
            excludePatterns: /vet\b|animal|pharmacy|chemist|blood\s*bank|optical/i
        }
    }
};
