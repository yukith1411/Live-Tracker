/* =====================================================================
 * LIFESAVER — External API Services (Overpass, OSRM, Nominatim)
 * ===================================================================== */

window.LIFESAVER_SERVICES = (() => {
    const CONFIG = window.LIFESAVER_CONFIG;
    let capabilityRegistry = [];

    async function loadCapabilityRegistry() {
        try {
            const res = await fetchWithTimeout('data/hospital-capabilities.json', {}, 5000);
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data?.hospitals)) {
                capabilityRegistry = data.hospitals;
            }
        } catch (err) {
            console.warn('Capability registry not loaded (using OSM + heuristic rules):', err);
        }
    }

    function parseSpecialities(raw) {
        if (!raw || typeof raw !== 'string') return [];
        return raw
            .split(/[;,|]/)
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);
    }

    function evaluateHospitalCapability(hospital, emergencyType) {
        const rule = CONFIG.CAPABILITY_RULES?.[emergencyType] || CONFIG.CAPABILITY_RULES?.general;
        if (!rule || emergencyType === 'general') {
            return {
                eligible: !(rule?.excludePatterns?.test(hospital.name)),
                confidence: hospital.isEmergency ? 'likely' : 'unverified',
                badge: hospital.isEmergency ? '24/7 Emergency' : 'General',
                reason: ''
            };
        }

        const lowerName = (hospital.name || '').toLowerCase();

        // 1. Check verified local capability registry first (highest priority)
        const regEntry = capabilityRegistry.find(
            (entry) => entry.nameMatch && lowerName.includes(entry.nameMatch.toLowerCase())
        );
        if (regEntry && typeof regEntry.capabilities?.[emergencyType] === 'boolean') {
            const capable = regEntry.capabilities[emergencyType];
            return {
                eligible: capable,
                confidence: capable ? 'verified' : 'excluded',
                badge: capable ? `Verified ${rule.label.split(' ')[0]}` : 'Not Capable',
                reason: capable
                    ? (regEntry.notes || `Verified for ${rule.label}`)
                    : `Marked incapable of ${rule.label} in registry`
            };
        }

        // 2. Check explicit OpenStreetMap healthcare:speciality tags
        const osmSpecs = hospital.specialities || [];
        if (osmSpecs.length > 0) {
            const hasMatch = osmSpecs.some((s) =>
                rule.osmSpecialities.some((wanted) => s.includes(wanted))
            );
            if (hasMatch) {
                return {
                    eligible: true,
                    confidence: 'osm',
                    badge: `OSM: ${rule.label.split(' ')[0]}`,
                    reason: `OSM speciality tags: ${osmSpecs.join(', ')}`
                };
            }
            // If OSM explicitly lists specialties and none are general/emergency/matching, exclude
            const hasGeneral = osmSpecs.some((s) => /general|emergency|internal|multi/i.test(s));
            if (!hasGeneral) {
                return {
                    eligible: false,
                    confidence: 'excluded',
                    badge: 'Different Specialty',
                    reason: `Tagged only for: ${osmSpecs.join(', ')}`
                };
            }
        }

        // 3. Exclude obvious non-capable clinics / unrelated specialty hospitals
        if (rule.excludePatterns?.test(hospital.name)) {
            return {
                eligible: false,
                confidence: 'excluded',
                badge: 'Not Specialized',
                reason: `Appears to be a clinic or unrelated specialty for ${rule.label}`
            };
        }

        // 4. Positive match for multi-specialty / major / emergency / relevantly named hospitals
        if (rule.matchPatterns?.test(hospital.name)) {
            return {
                eligible: true,
                confidence: 'likely',
                badge: hospital.isEmergency ? 'Emergency • Confirm' : 'Likely Capable',
                reason: 'Major/multi-specialty hospital — call 108 or hospital to confirm department readiness'
            };
        }

        // 5. Generic unnamed/unclassified hospitals stay visible as "Call to Confirm" only if marked emergency
        if (hospital.isEmergency) {
            return {
                eligible: true,
                confidence: 'unverified',
                badge: 'Call to Confirm',
                reason: 'Emergency-tagged facility; specialty unverified in OSM'
            };
        }

        // Unknown small hospital/clinic with no emergency or specialty signal -> exclude in strict mode
        return {
            eligible: false,
            confidence: 'excluded',
            badge: 'Unverified',
            reason: `No ${rule.label} capability data found`
        };
    }

    const deg2rad = (deg) => deg * (Math.PI / 180);

    function getDistanceKm(lat1, lon1, lat2, lon2) {
        const R = 6371;
        const dLat = deg2rad(lat2 - lat1);
        const dLon = deg2rad(lon2 - lon1);
        const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(deg2rad(lat1)) *
                Math.cos(deg2rad(lat2)) *
                Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function formatDistance(meters) {
        if (!Number.isFinite(meters) || meters < 0) return '0 m';
        return meters < 1000
            ? `${Math.round(meters)} m`
            : `${(meters / 1000).toFixed(1)} km`;
    }

    /**
     * Exact point-to-segment distance and projection fraction in local equirectangular meters.
     * Prevents false off-route errors on long straight highway segments where vertices are far apart.
     */
    function projectPointToSegment(lat, lng, lat1, lng1, lat2, lng2) {
        const refLatRad = deg2rad((lat1 + lat2) * 0.5);
        const mPerDegLat = 111320;
        const mPerDegLng = Math.max(1, 111320 * Math.cos(refLatRad));

        const ax = (lng1 - lng) * mPerDegLng;
        const ay = (lat1 - lat) * mPerDegLat;
        const bx = (lng2 - lng) * mPerDegLng;
        const by = (lat2 - lat) * mPerDegLat;

        const dx = bx - ax;
        const dy = by - ay;
        const segLenSq = dx * dx + dy * dy;

        let t = 0;
        if (segLenSq > 0) {
            t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / segLenSq));
        }

        const px = ax + t * dx;
        const py = ay + t * dy;
        const distMeters = Math.hypot(px, py);

        const projLat = lat1 + t * (lat2 - lat1);
        const projLng = lng1 + t * (lng2 - lng1);

        return { distMeters, t, projLat, projLng };
    }

    /**
     * Evaluates how a live user coordinate aligns with an OSRM GeoJSON LineString
     * using exact point-to-segment projection.
     */
    function analyzeRoutePosition(lat, lng, coords) {
        if (!Array.isArray(coords) || coords.length < 2) {
            return {
                closestIndex: 0,
                offRouteMeters: 0,
                fraction: 0,
                remainingKm: 0,
                traveledCoords: [],
                remainingCoords: coords || []
            };
        }

        const cumDistKm = [0];
        for (let i = 1; i < coords.length; i++) {
            const d = getDistanceKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
            cumDistKm.push(cumDistKm[i - 1] + d);
        }
        const totalKm = Math.max(0.001, cumDistKm[cumDistKm.length - 1]);

        let bestSegIdx = 0;
        let bestDistM = Infinity;
        let bestT = 0;
        let bestProjLat = coords[0][1];
        let bestProjLng = coords[0][0];

        for (let i = 1; i < coords.length; i++) {
            const res = projectPointToSegment(
                lat,
                lng,
                coords[i - 1][1],
                coords[i - 1][0],
                coords[i][1],
                coords[i][0]
            );
            if (res.distMeters < bestDistM) {
                bestDistM = res.distMeters;
                bestSegIdx = i - 1;
                bestT = res.t;
                bestProjLat = res.projLat;
                bestProjLng = res.projLng;
            }
        }

        const segLenKm = cumDistKm[bestSegIdx + 1] - cumDistKm[bestSegIdx];
        const traveledKm = cumDistKm[bestSegIdx] + bestT * segLenKm;
        const remainingKm = Math.max(0, totalKm - traveledKm);
        const fraction = Math.max(0, Math.min(1, traveledKm / totalKm));

        const projPoint = [bestProjLng, bestProjLat];
        return {
            closestIndex: bestSegIdx,
            offRouteMeters: bestDistM,
            fraction,
            remainingKm,
            traveledCoords: [...coords.slice(0, bestSegIdx + 1), projPoint],
            remainingCoords: [projPoint, ...coords.slice(bestSegIdx + 1)]
        };
    }

    async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }

    function parseAddress(tags, lat, lng) {
        const parts = [
            tags['addr:housenumber'],
            tags['addr:street'],
            tags['addr:suburb'] || tags['addr:neighbourhood'],
            tags['addr:city'] || tags['addr:town']
        ].filter(Boolean);

        if (parts.length > 0) return parts.join(', ');
        if (tags.addr_full) return tags.addr_full;
        if (tags.address) return tags.address;
        return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }

    function isClinicFacility(name, tags = {}) {
        const lowerAmenity = (tags.amenity || '').toLowerCase();
        const lowerHealthcare = (tags.healthcare || '').toLowerCase();
        if (lowerAmenity === 'clinic' || lowerHealthcare === 'clinic' || lowerHealthcare === 'doctor' || lowerHealthcare === 'dentist') {
            return true;
        }
        const n = (name || '').toLowerCase();
        // Major hospitals should stay classified as hospitals even if "clinic" appears in a subtitle
        if (/multi[\s-]?special|super[\s-]?special|medical college|government hospital|general hospital|trauma|emergency hospital/i.test(n)) {
            return false;
        }
        return /\bclinic\b|polyclinic|dispensary|nursing\s*home|dental|optical|eye\s*care|primary\s*health|\bphc\b|health\s*centre|health\s*center|skin\s*care|maternity\s*home/i.test(n);
    }

    function parseHospitalElements(elements, userLat, userLng, maxRangeKm) {
        const seen = new Set();
        const hospitals = [];

        for (const el of elements) {
            const lat = el.lat ?? el.center?.lat;
            const lon = el.lon ?? el.center?.lon;
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

            const tags = el.tags || {};
            const name =
                tags.name ||
                tags.official_name ||
                tags['name:en'] ||
                'Medical Facility';

            // Deduplicate identical facilities returned as both node and way (~11m tolerance)
            const dedupeKey = `${name.toLowerCase()}_${lat.toFixed(4)}_${lon.toFixed(4)}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            const distance = getDistanceKm(userLat, userLng, lat, lon);
            if (distance > maxRangeKm) continue;

            const isClinic = isClinicFacility(name, tags);
            const isEmergency =
                !isClinic &&
                (tags.emergency === 'yes' ||
                    /trauma|emergency|casualty|multispecial|multi-special/i.test(name) ||
                    tags.opening_hours === '24/7');

            hospitals.push({
                id: `${el.type}-${el.id}`,
                name,
                lat,
                lng: lon,
                distance,
                isClinic,
                isEmergency,
                type: isClinic ? 'CLINIC' : (isEmergency ? 'EMERGENCY' : 'HOSPITAL'),
                specialities: parseSpecialities(tags['healthcare:speciality'] || tags.speciality),
                phone: tags.phone || tags['contact:phone'] || '',
                openingHours: tags.opening_hours || (isEmergency ? '24/7' : ''),
                address: parseAddress(tags, lat, lon)
            });
        }

        return hospitals.sort((a, b) => a.distance - b.distance);
    }

    async function fetchNominatimTerm(term, left, top, right, bottom, limit = 50) {
        const params = new URLSearchParams({
            q: term,
            format: 'json',
            limit: String(limit),
            addressdetails: '1',
            extratags: '1',
            bounded: '1',
            viewbox: `${left},${top},${right},${bottom}`
        });

        const res = await fetchWithTimeout(
            `${CONFIG.NOMINATIM_URL}?${params.toString()}`,
            { headers: { Accept: 'application/json' } },
            14000
        );

        if (!res.ok) {
            throw new Error(`Nominatim ${term} fallback failed (HTTP ${res.status})`);
        }
        return res.json();
    }

    async function fetchHospitalsViaNominatim(lat, lng, radiusKm) {
        const latDelta = radiusKm / 111.32;
        const lngDelta = radiusKm / Math.max(20, 111.32 * Math.cos(deg2rad(lat)));
        const left = lng - lngDelta;
        const right = lng + lngDelta;
        const top = lat + latDelta;
        const bottom = lat - latDelta;

        const boxes =
            radiusKm >= 50
                ? [
                      [left, top, lng, lat],
                      [lng, top, right, lat],
                      [left, lat, lng, bottom],
                      [lng, lat, right, bottom]
                  ]
                : [[left, top, right, bottom]];

        const items = [];
        let lastErr = null;
        for (const [bLeft, bTop, bRight, bBottom] of boxes) {
            const settled = await Promise.allSettled([
                fetchNominatimTerm('hospital', bLeft, bTop, bRight, bBottom, 50),
                fetchNominatimTerm('clinic', bLeft, bTop, bRight, bBottom, 50)
            ]);
            for (const r of settled) {
                if (r.status === 'fulfilled' && Array.isArray(r.value)) {
                    items.push(...r.value);
                } else if (r.status === 'rejected') {
                    lastErr = r.reason;
                }
            }
        }

        if (items.length === 0 && lastErr) {
            throw lastErr;
        }

        const seen = new Set();
        const hospitals = [];

        for (const item of items) {
            const hLat = parseFloat(item.lat);
            const hLng = parseFloat(item.lon);
            if (!Number.isFinite(hLat) || !Number.isFinite(hLng)) continue;

            const name =
                item.name ||
                (item.display_name ? item.display_name.split(',')[0].trim() : 'Medical Facility');
            const dedupeKey = `${name.toLowerCase()}_${hLat.toFixed(4)}_${hLng.toFixed(4)}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            const distance = getDistanceKm(lat, lng, hLat, hLng);
            if (distance > radiusKm) continue;

            const extratags = item.extratags || {};
            const isClinic = isClinicFacility(name, { ...extratags, amenity: item.type, healthcare: item.class });
            const isEmergency =
                !isClinic &&
                (extratags.emergency === 'yes' ||
                    /trauma|emergency|casualty|multispecial|multi-special|apollo|fortis|manipal/i.test(name) ||
                    extratags.opening_hours === '24/7');

            hospitals.push({
                id: `nom-${item.place_id}`,
                name,
                lat: hLat,
                lng: hLng,
                distance,
                isClinic,
                isEmergency,
                type: isClinic ? 'CLINIC' : (isEmergency ? 'EMERGENCY' : 'HOSPITAL'),
                specialities: parseSpecialities(extratags['healthcare:speciality'] || extratags.speciality),
                phone: extratags.phone || extratags['contact:phone'] || '',
                openingHours: extratags.opening_hours || (isEmergency ? '24/7' : ''),
                address: item.display_name || `${hLat.toFixed(4)}, ${hLng.toFixed(4)}`
            });
        }

        return hospitals.sort((a, b) => a.distance - b.distance);
    }

    async function fetchOverpassQuery(query, timeoutMs) {
        let lastError = null;
        for (const endpoint of CONFIG.OVERPASS_ENDPOINTS) {
            try {
                const res = await fetchWithTimeout(
                    endpoint,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                        body: query
                    },
                    timeoutMs
                );
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status} from ${endpoint}`);
                }
                const text = await res.text();
                const data = JSON.parse(text);
                return data.elements || [];
            } catch (err) {
                console.warn('Overpass mirror failed:', endpoint, err);
                lastError = err;
            }
        }
        throw lastError || new Error('All Overpass endpoints failed.');
    }

    async function fetchNearbyHospitals(lat, lng, radiusKm) {
        const radiusMeters = Math.round(radiusKm * 1000);
        const overpassTimeoutSec = radiusKm >= 100 ? 60 : radiusKm >= 50 ? 40 : 22;
        const clientTimeoutMs = radiusKm >= 100 ? 65000 : radiusKm >= 50 ? 45000 : 25000;

        // For large radii (>= 50 km), query hospitals and clinics separately in parallel
        // so Overpass doesn't time out or truncate the combined result set.
        if (radiusKm >= 50) {
            const hospitalQuery = `
                [out:json][timeout:${overpassTimeoutSec}];
                nwr["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
                out center;
            `;
            const clinicQuery = `
                [out:json][timeout:${overpassTimeoutSec}];
                nwr["amenity"="clinic"](around:${radiusMeters},${lat},${lng});
                out center;
            `;

            const [hRes, cRes] = await Promise.allSettled([
                fetchOverpassQuery(hospitalQuery, clientTimeoutMs),
                fetchOverpassQuery(clinicQuery, clientTimeoutMs)
            ]);

            const combined = [];
            if (hRes.status === 'fulfilled') combined.push(...hRes.value);
            if (cRes.status === 'fulfilled') combined.push(...cRes.value);

            if (combined.length > 0) {
                const parsed = parseHospitalElements(combined, lat, lng, radiusKm);
                if (parsed.length > 0) {
                    return { hospitals: parsed, source: 'overpass' };
                }
            }
        } else {
            const query = `
                [out:json][timeout:${overpassTimeoutSec}];
                (
                    nwr["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
                    nwr["amenity"="clinic"](around:${radiusMeters},${lat},${lng});
                );
                out center;
            `;
            try {
                const elements = await fetchOverpassQuery(query, clientTimeoutMs);
                const parsed = parseHospitalElements(elements, lat, lng, radiusKm);
                if (parsed.length > 0) {
                    return { hospitals: parsed, source: 'overpass' };
                }
            } catch (err) {
                console.warn('Overpass scan failed, falling back to Nominatim:', err);
            }
        }

        // Fallback to Nominatim bounded search (2x2 quadrants for >= 50 km)
        const fallbackHospitals = await fetchHospitalsViaNominatim(lat, lng, radiusKm);
        return { hospitals: fallbackHospitals, source: 'nominatim' };
    }

    async function fetchDrivingRoute(startLng, startLat, endLng, endLat) {
        const url =
            `${CONFIG.OSRM_BASE_URL}/${startLng},${startLat};${endLng},${endLat}` +
            `?overview=full&geometries=geojson&steps=true`;

        const res = await fetchWithTimeout(url, {}, 14000);
        if (!res.ok) {
            throw new Error(`Routing service returned HTTP ${res.status}`);
        }

        const data = await res.json();
        if (!data.routes || data.routes.length === 0) {
            throw new Error('No driving route found between these points.');
        }

        return data.routes[0];
    }

    async function reverseGeocode(lat, lng) {
        try {
            const params = new URLSearchParams({
                lat: String(lat),
                lon: String(lng),
                format: 'json',
                zoom: '17',
                addressdetails: '1'
            });
            const res = await fetchWithTimeout(
                `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
                { headers: { Accept: 'application/json' } },
                6000
            );
            if (!res.ok) return '';
            const data = await res.json();
            const a = data.address || {};
            const shortParts = [
                a.road || a.pedestrian || a.neighbourhood || a.suburb,
                a.city_district || a.city || a.town || a.village
            ].filter(Boolean);
            return shortParts.join(', ') || (data.display_name ? data.display_name.split(',').slice(0, 2).join(', ') : '');
        } catch {
            return '';
        }
    }

    async function searchLocations(query) {
        const params = new URLSearchParams({
            q: query,
            format: 'json',
            limit: '5',
            addressdetails: '1'
        });

        const res = await fetchWithTimeout(
            `${CONFIG.NOMINATIM_URL}?${params.toString()}`,
            {
                headers: {
                    Accept: 'application/json'
                }
            },
            10000
        );

        if (!res.ok) {
            throw new Error(`Location search failed (HTTP ${res.status})`);
        }

        const items = await res.json();
        return items.map((item) => ({
            label: item.display_name,
            lat: parseFloat(item.lat),
            lng: parseFloat(item.lon)
        }));
    }

    function formatStepInstruction(step) {
        const maneuver = step.maneuver || {};
        const type = maneuver.type || 'continue';
        const modifier = maneuver.modifier ? maneuver.modifier.replace(/_/g, ' ') : '';
        const roadName = step.name ? ` onto ${step.name}` : '';

        if (type === 'depart') {
            return modifier ? `Head ${modifier}${roadName}` : `Depart${roadName}`;
        }
        if (type === 'arrive') {
            return 'Arrive at hospital destination';
        }
        if (type === 'roundabout' || type === 'rotary') {
            return `Enter roundabout${roadName}`;
        }
        if (type === 'turn') {
            return `Turn ${modifier || 'ahead'}${roadName}`;
        }
        if (type === 'fork') {
            return `Keep ${modifier || 'ahead'} at fork${roadName}`;
        }
        if (type === 'merge') {
            return `Merge ${modifier || ''}${roadName}`.replace(/\s+/g, ' ');
        }
        return modifier ? `Continue ${modifier}${roadName}` : `Continue straight${roadName}`;
    }

    function getStepIconClass(step) {
        const modifier = step?.maneuver?.modifier || '';
        const type = step?.maneuver?.type || '';
        if (type === 'arrive') return 'fa-flag-checkered';
        if (type === 'roundabout' || type === 'rotary') return 'fa-rotate-right';
        if (modifier.includes('left')) return 'fa-arrow-turn-up fa-flip-horizontal';
        if (modifier.includes('right')) return 'fa-arrow-turn-up';
        return 'fa-arrow-up';
    }

    async function logEvent(eventType, payload = {}) {
        try {
            await fetch('/api/log', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ eventType, ...payload })
            });
        } catch {
            // Non-blocking: ignore if running without backend logger
        }
    }

    return {
        getDistanceKm,
        formatDistance,
        analyzeRoutePosition,
        loadCapabilityRegistry,
        evaluateHospitalCapability,
        fetchNearbyHospitals,
        fetchDrivingRoute,
        reverseGeocode,
        searchLocations,
        formatStepInstruction,
        getStepIconClass,
        logEvent
    };
})();
